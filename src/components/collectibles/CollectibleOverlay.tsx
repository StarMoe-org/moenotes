"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import DetailOverlay from "@/components/shared/DetailOverlay";
import Lightbox, { type LightboxImage } from "@/components/shared/Lightbox";
import CharacterAvatarStack, { type AvatarStackCharacter } from "@/components/shared/CharacterAvatarStack";
import ServerSchedules from "@/components/shared/ServerSchedules";
import ServerAvailabilityBadge from "@/components/shared/ServerAvailabilityBadge";
import { SiriusIcon } from "@/components/shared/SiriusLoader";
import { copyImage, downloadImage } from "@/lib/collectibles/image-client";
import { formatMasterDate } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import type { ServerFaceted, ServerFacetedValue, ServerVariants } from "@/lib/servers/facets";

export interface CollectibleFact {
  label: string;
  value: ReactNode;
}

interface Scheduled {
  startAt: string;
  endAt: string;
}

export interface CollectibleOverlayProps<T extends ServerFaceted<{ id: number }>> {
  locale: AppLocale;
  servers: readonly GameServer[];
  entry: (T & Partial<Scheduled>) | null;
  onClose: () => void;
  title: string;
  closeLabel: string;
  results: readonly T[];
  toImage: (item: T) => LightboxImage;
  onNavigate: (id: number) => void;
  frame?: "square" | "wide";
  description?: ReactNode;
  characters?: readonly AvatarStackCharacter[];
  facts?: readonly CollectibleFact[];
  children?: ReactNode;
}

type CopyState = "idle" | "copying" | "image" | "link" | "error";

const actionButton = "icon-button icon-button-small";
const checkIcon = <svg className="text-success" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>;

export default function CollectibleOverlay<T extends ServerFaceted<{ id: number }>>({
  locale, servers, entry, onClose, title, closeLabel, results, toImage, onNavigate,
  frame = "square", description, characters = [], facts = [], children,
}: CollectibleOverlayProps<T>) {
  const timeZone = useDisplayTimeZone();
  const [zoomed, setZoomed] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [downloading, setDownloading] = useState(false);
  // A deep-linked entry the current filters hide is viewed on its own.
  const listedIndex = entry ? results.findIndex((item) => item.id === entry.id) : -1;
  const gallery = useMemo(() => (listedIndex >= 0 ? results.map(toImage) : entry ? [toImage(entry)] : []), [listedIndex, results, toImage, entry]);
  const galleryIndex = Math.max(0, listedIndex);
  const image = gallery[galleryIndex];
  const imageUrl = image?.src ?? "";

  const entryId = entry?.id;
  useEffect(() => {
    setCopyState("idle");
    if (entryId === undefined) setZoomed(false);
  }, [entryId]);

  const handleDownload = async () => {
    if (!image?.downloadName) return;
    setDownloading(true);
    await downloadImage(image.src, image.downloadName);
    setDownloading(false);
  };

  const handleCopy = async () => {
    if (!imageUrl) return;
    setCopyState("copying");
    setCopyState(await copyImage(imageUrl));
    window.setTimeout(() => setCopyState("idle"), 1800);
  };

  const copyMessage = copyState === "image" || copyState === "link" || copyState === "error" ? t(locale, `cards.assets.copyStates.${copyState}`) : "";
  const headerActions = entry && imageUrl ? (
    <>
      <button type="button" onClick={handleDownload} disabled={downloading} className={actionButton} aria-label={t(locale, "lightbox.download")} title={t(locale, "lightbox.download")}>
        {downloading ? <SiriusIcon className="" /> : (
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
        )}
      </button>
      <button type="button" onClick={handleCopy} disabled={copyState === "copying"} className={actionButton} aria-label={t(locale, "cards.assets.copyImage")} title={copyMessage || t(locale, "cards.assets.copyImage")}>
        {copyState === "copying" ? <SiriusIcon className="" /> : copyState === "image" || copyState === "link" ? checkIcon : copyState === "error" ? (
          <svg className="text-error" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        ) : (
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
        )}
      </button>
    </>
  ) : undefined;

  const releasedAt = entry?.startAt ? formatMasterDate(entry.startAt, locale, true, timeZone) : "";
  const schedule: ServerFacetedValue<Scheduled> | null = entry && entry.startAt !== undefined
    ? {
      value: { startAt: entry.startAt ?? "", endAt: entry.endAt ?? "" },
      servers: entry.servers,
      ...(entry.serverVariants ? { serverVariants: entry.serverVariants as ServerVariants<Scheduled> } : {}),
    }
    : null;

  return (
    <>
      <DetailOverlay locale={locale} open={entry !== null} onClose={onClose} title={title} closeLabel={closeLabel} size={frame === "wide" ? "xl" : "lg"} headerActions={headerActions}>
        {entry ? (
          <div className="space-y-2">
            <span className="sr-only" role="status">{copyMessage}</span>
            {imageUrl ? (
              <button
                type="button"
                onClick={() => setZoomed(true)}
                aria-label={t(locale, "lightbox.label")}
                className={`block w-full cursor-zoom-in overflow-hidden ${frame === "wide" ? "bg-paper" : "transparency-grid p-2"}`}
              >
                <img className={`mx-auto object-contain ${frame === "wide" ? "max-h-[60vh] w-full" : "max-h-[45vh] w-auto max-w-full"}`} src={imageUrl} alt={image?.alt ?? title} />
              </button>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <ServerAvailabilityBadge locale={locale} entity={entry} servers={servers} showLabel />
            </div>
            {description ? <div className="whitespace-pre-line text-sm [overflow-wrap:anywhere]">{description}</div> : null}
            {characters.length > 0 ? (
              <div>
                <p className="mb-1.5 text-caption text-muted">{t(locale, "nav.items.characters")}</p>
                <CharacterAvatarStack locale={locale} characters={characters} max={8} size="lg" showNames />
              </div>
            ) : null}
            <dl className="divide-y divide-divider text-sm tabular-nums [overflow-wrap:anywhere]">
              {facts.map((fact) => (
                <div key={fact.label} className="grid grid-cols-[minmax(0,35%)_minmax(0,1fr)] gap-2 py-2">
                  <dt className="text-muted">{fact.label}</dt>
                  <dd className="text-right">{fact.value}</dd>
                </div>
              ))}
              {releasedAt ? (
                <div className="grid grid-cols-[minmax(0,35%)_minmax(0,1fr)] gap-2 py-2">
                  <dt className="text-muted">{t(locale, "sorting.date")}</dt>
                  <dd className="text-right">{releasedAt}</dd>
                </div>
              ) : null}
              <div className="grid grid-cols-[minmax(0,35%)_minmax(0,1fr)] gap-2 py-2">
                <dt className="text-muted">ID</dt>
                <dd className="text-right">#{entry.id}</dd>
              </div>
            </dl>
            {schedule ? <ServerSchedules locale={locale} faceted={schedule} servers={servers} alwaysLabel={t(locale, "schedule.permanent")} /> : null}
            {children}
          </div>
        ) : null}
      </DetailOverlay>
      <Lightbox
        locale={locale}
        images={gallery}
        index={galleryIndex}
        open={zoomed && entry !== null && gallery.length > 0}
        onClose={() => setZoomed(false)}
        {...(listedIndex >= 0 ? { onIndexChange: (index: number) => { const next = results[index]; if (next) onNavigate(next.id); } } : {})}
      />
    </>
  );
}
