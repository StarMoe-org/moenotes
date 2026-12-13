"use client";

import { memo, useEffect, useRef, useState, type ChangeEvent } from "react";
import Switch from "@mui/material/Switch";
import Modal from "@/components/shared/Modal";
import type { GameServer } from "@/config/servers";
import {
  parseProfileDocumentJson,
  serializeProfileDocument,
} from "@/lib/profile-maker/document";
import {
  copyProfilePngToClipboard,
  downloadProfilePng,
  downloadTextFile,
  type ProfileExportProgress,
} from "@/lib/profile-maker/exporter";
import {
  exportUnitySaveData,
  importUnitySaveData,
} from "@/lib/profile-maker/game-compat";
import type { ProfileImageLoader } from "@/lib/profile-maker/image-loader";
import type {
  ProfileAssetCatalog,
  ProfileDocument,
  ProfileExportScale,
  ProfileImageSourceRef,
} from "@/types/profile-maker";
import type { ProfileMakerStrings } from "./ProfileMakerTool";

type DialogTab = "png" | "json-export" | "json-import";

function buildSafeBaseFileName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "profile-card";
}

export interface ExportImportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  document: ProfileDocument;
  imageLoader: ProfileImageLoader;
  resolvedCatalog: ProfileAssetCatalog;
  server: GameServer;
  resolveSourceUrl: (source: ProfileImageSourceRef) => string | null;
  onImportDocument: (doc: ProfileDocument) => void;
  strings: ProfileMakerStrings;
}

export default memo(function ExportImportDialog({
  isOpen,
  onClose,
  document: doc,
  imageLoader,
  resolvedCatalog,
  server,
  resolveSourceUrl,
  onImportDocument,
  strings,
}: ExportImportDialogProps) {
  const [activeTab, setActiveTab] = useState<DialogTab>("png");
  const [scale, setScale] = useState<ProfileExportScale>(2);
  const [applyCornerRadius, setApplyCornerRadius] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exportProgress, setExportProgress] = useState<ProfileExportProgress | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [importText, setImportText] = useState("");
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStatusMessage(null);
    setErrorMessage(null);
    setExportProgress(null);
    setImportWarnings([]);
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [isOpen]);

  const clearFeedback = () => {
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const formatProgressLabel = (): string => {
    if (!exportProgress) return strings.exporting;
    if (exportProgress.phase === "assets" && exportProgress.total > 0) {
      return strings.exportProgress
        .replace("{loaded}", String(exportProgress.loaded))
        .replace("{total}", String(exportProgress.total));
    }
    return strings.exportEncoding;
  };

  const handleDownloadPng = async () => {
    clearFeedback();
    setImportWarnings([]);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setBusy(true);
    try {
      const report = await downloadProfilePng(
        doc,
        imageLoader,
        { scale, applyCornerRadius },
        resolveSourceUrl,
        { onProgress: setExportProgress, signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (report.failedUrls.length > 0) {
        setImportWarnings([
          strings.exportPartialWarning.replace(
            "{count}",
            String(report.failedUrls.length),
          ),
        ]);
      } else {
        onClose();
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setErrorMessage(
        error instanceof Error && error.message
          ? `${strings.exportPngFailed}: ${error.message}`
          : strings.exportPngFailed,
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setExportProgress(null);
      setBusy(false);
    }
  };

  const handleCopyPng = async () => {
    clearFeedback();
    setImportWarnings([]);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setBusy(true);
    try {
      const result = await copyProfilePngToClipboard(
        doc,
        imageLoader,
        { scale, applyCornerRadius },
        resolveSourceUrl,
        { onProgress: setExportProgress, signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (result.failedUrls.length > 0) {
        setImportWarnings([
          strings.exportPartialWarning.replace(
            "{count}",
            String(result.failedUrls.length),
          ),
        ]);
      }
      if (result.status === "copied") {
        setStatusMessage(strings.copyPngSuccess);
      } else if (result.status === "unsupported") {
        setErrorMessage(strings.copyPngUnsupported);
      } else {
        setErrorMessage(strings.copyPngFailed);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setErrorMessage(
        error instanceof Error && error.message
          ? `${strings.exportPngFailed}: ${error.message}`
          : strings.exportPngFailed,
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setExportProgress(null);
      setBusy(false);
    }
  };

  const handleDownloadDocumentJson = () => {
    clearFeedback();
    const json = serializeProfileDocument(doc);
    const fileName = `${buildSafeBaseFileName(doc.meta.title)}.profile.json`;
    downloadTextFile(json, fileName);
  };

  const handleDownloadGameSaveJson = () => {
    clearFeedback();
    const saveData = exportUnitySaveData(doc);
    const fileName = `${buildSafeBaseFileName(doc.meta.title)}.gamedata.json`;
    downloadTextFile(JSON.stringify(saveData, null, 2), fileName);
  };

  const runImportFromText = (rawText: string) => {
    clearFeedback();
    setImportWarnings([]);

    const trimmed = rawText.trim();
    if (!trimmed) {
      setErrorMessage(strings.importInvalidError);
      return;
    }

    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        "schemaVersion" in parsed
      ) {
        const importedDoc = parseProfileDocumentJson(trimmed);
        onImportDocument(importedDoc);
        setStatusMessage(strings.importSuccess);
        return;
      }

      if (
        typeof parsed === "object" &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        "items" in parsed &&
        Array.isArray((parsed as { items?: unknown }).items)
      ) {
        const result = importUnitySaveData(parsed, resolvedCatalog, server);
        onImportDocument(result.document);
        setImportWarnings(result.warnings);
        setStatusMessage(strings.importSuccess);
        return;
      }

      setErrorMessage(strings.importInvalidError);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? `${strings.importInvalidError}: ${error.message}`
          : strings.importInvalidError,
      );
    }
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const content = await file.text();
      setImportText(content);
      runImportFromText(content);
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message
          ? `${strings.importInvalidError}: ${error.message}`
          : strings.importInvalidError,
      );
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={strings.exportImportTitle}
      closeLabel={strings.close}
      size="md"
      historyNavigation={false}
    >
      <div className="flex flex-col gap-4">
        <div role="tablist" className="tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "png"}
            onClick={() => {
              clearFeedback();
              setActiveTab("png");
            }}
            className="tab"
          >
            {strings.tabExportPng}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "json-export"}
            onClick={() => {
              clearFeedback();
              setActiveTab("json-export");
            }}
            className="tab"
          >
            {strings.tabExportJson}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "json-import"}
            onClick={() => {
              clearFeedback();
              setActiveTab("json-import");
            }}
            className="tab"
          >
            {strings.tabImportJson}
          </button>
        </div>

        {activeTab === "png" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">
                {strings.exportScale}
              </span>
              <div className="toggle-group w-full">
                <button
                  type="button"
                  aria-pressed={scale === 1}
                  onClick={() => setScale(1)}
                  className="toggle-button text-sm"
                >
                  {strings.exportScale1x}
                </button>
                <button
                  type="button"
                  aria-pressed={scale === 2}
                  onClick={() => setScale(2)}
                  className="toggle-button text-sm"
                >
                  {strings.exportScale2x}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 overflow-hidden rounded-[2px] border border-divider px-3 py-2">
              <span className="text-sm text-ink">{strings.applyCornerRadius}</span>
              <Switch
                checked={applyCornerRadius}
                slotProps={{ input: { "aria-label": strings.applyCornerRadius } }}
                onChange={(_, checked) => setApplyCornerRadius(checked)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleCopyPng}
                className="button button-outline"
              >
                {busy ? formatProgressLabel() : strings.copyPng}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDownloadPng}
                className="button button-primary"
              >
                {busy ? formatProgressLabel() : strings.downloadPng}
              </button>
            </div>
          </div>
        )}

        {activeTab === "json-export" && (
          <div className="flex flex-col gap-3">
            <div className="outlined-card flex flex-col gap-2 p-3">
              <p className="text-xs text-muted">{strings.exportDocumentJsonHint}</p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleDownloadDocumentJson}
                  className="button button-primary"
                >
                  {strings.exportDocumentJson}
                </button>
              </div>
            </div>

            <div className="outlined-card flex flex-col gap-2 p-3">
              <p className="text-xs text-muted">{strings.exportGameSaveJsonHint}</p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleDownloadGameSaveJson}
                  className="button button-outline"
                >
                  {strings.exportGameSaveJson}
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "json-import" && (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">
                {strings.importFromFile}
              </span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileUpload}
                className="text-sm text-ink file:mr-3 file:rounded-[2px] file:border file:border-divider file:bg-subtle file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">
                {strings.importJsonLabel}
              </span>
              <textarea
                rows={7}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={strings.importJsonPlaceholder}
                className="w-full rounded-[2px] border border-control bg-transparent p-2 font-mono text-base text-ink focus:border-primary focus:outline-none sm:text-xs"
              />
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => runImportFromText(importText)}
                className="button button-primary"
              >
                {strings.importButton}
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-[2px] border border-error bg-error-light px-3 py-2 text-xs text-error-text"
          >
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="rounded-[2px] border border-success bg-success-light px-3 py-2 text-xs text-success-text"
          >
            {statusMessage}
          </div>
        )}

        {importWarnings.length > 0 && (
          <div className="rounded-[2px] border border-warning bg-warning-light px-3 py-2 text-xs text-warning-text">
            <p className="font-medium">{strings.importWarningsHeading}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {importWarnings.map((warning, index) => (
                <li key={`${index}-${warning}`}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
});
