"use client";

import SiriusLoader, { SiriusIcon } from "@/components/shared/SiriusLoader";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { t } from "@/i18n";
import type { AppLocale } from "@/config/locales";
import { assetConfig } from "@/config/assets";
import BaseFilters, { FilterSection } from "@/components/shared/BaseFilters";
import { CollectionFilter } from "@/components/shared/CollectionToolbar";
import CollectionViewSwitch from "@/components/shared/CollectionViewSwitch";
import Modal from "@/components/shared/Modal";
import Popover from "@/components/shared/Popover";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import { useAssetBrowserQuery } from "@/components/tools/use-asset-browser-query";
import { AssetBrowserError, assetBrowserUrl, defaultCatalog, downloadAssetFile, fetchAssetBrowser, formatAssetBytes } from "@/lib/assets/browser-client";
import { getAssetBrowserPreview } from "@/lib/assets/preview";
import { serverOfAssetRegion } from "@/lib/assets/release";
import { GAME_SERVER_PROFILES, GAME_SERVERS, PRIMARY_SERVER, type GameServer } from "@/config/servers";
import { useContentServer } from "@/lib/servers/use-content-server";
import type { AssetCatalog, AssetRegion, BundleBrowsePage, BundleContent, BundleScanStatus } from "@/types/asset-browser";

interface Props { locale: AppLocale }
interface Location { directory: string; page: number }
type IconName =
  | "folder"
  | "folderOpen"
  | "file"
  | "image"
  | "audio"
  | "video"
  | "code"
  | "back"
  | "forward"
  | "up"
  | "refresh"
  | "home"
  | "chevronRight"
  | "chevronDown"
  | "sidebar"
  | "copy"
  | "check"
  | "search"
  | "close"
  | "download";

type FileCategory = "all" | "folder" | "image" | "audio" | "video" | "data";

const PAGE_SIZE = 50;
const ROOT: Location = { directory: "", page: 0 };
const pathButton = "interactive min-h-8 rounded-[2px] px-2 text-muted hover:text-ink";

function Icon({ name, className = "", fit = false }: { name: IconName; className?: string; fit?: boolean }) {
  const paths: Record<IconName, ReactNode> = {
    folder: (
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    ),
    folderOpen: (
      <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
    ),
    file: (
      <>
        <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
        <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      </>
    ),
    image: (
      <>
        <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
        <circle cx="9" cy="9" r="2" />
        <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
      </>
    ),
    audio: (
      <>
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </>
    ),
    video: (
      <>
        <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
        <rect x="2" y="6" width="14" height="12" rx="2" />
      </>
    ),
    code: (
      <>
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </>
    ),
    back: <path d="m15 18-6-6 6-6" />,
    forward: <path d="m9 18 6-6-6-6" />,
    up: <path d="m18 15-6-6-6 6" />,
    refresh: (
      <>
        <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
        <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
        <path d="M21 21v-5h-5" />
      </>
    ),
    home: (
      <>
        <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </>
    ),
    chevronRight: <path d="m9 18 6-6-6-6" />,
    chevronDown: <path d="m6 9 6 6 6-6" />,
    sidebar: (
      <>
        <rect width="18" height="18" x="3" y="3" rx="2" />
        <path d="M9 3v18" />
      </>
    ),
    copy: (
      <>
        <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
        <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
      </>
    ),
    check: <path d="M20 6 9 17l-5-5" />,
    search: (
      <>
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </>
    ),
    close: <path d="M18 6 6 18M6 6l12 12" />,
    download: (
      <>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" x2="12" y1="15" y2="3" />
      </>
    ),
  };

  const hasWidth = /\bw-/.test(className);
  const hasHeight = /\bh-/.test(className);
  const sizeClasses = fit ? "" : `${hasWidth ? "" : "w-4"} ${hasHeight ? "" : "h-4"}`;
  const finalClass = `${sizeClasses} shrink-0 ${className}`.trim();

  return (
    <svg
      className={finalClass}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function ToolButton({ icon, label, onClick, disabled = false, active = false }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <button
      type="button"
      className="icon-button icon-button-small"
      title={label}
      aria-label={label}
      aria-expanded={icon === "sidebar" ? active : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} fit />
    </button>
  );
}

function ScopeSelect({ title, value, options, onChange }: { title: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  const selected = options.find((option) => option.value === value);
  return (
    <FilterSection title={title}>
      <Popover matchTriggerWidth trigger={({ ref, onClick, ...aria }) => (
        <button ref={ref} type="button" onClick={onClick} {...aria} disabled={!options.length} aria-label={`${title}: ${selected?.label ?? ""}`} className="interactive flex w-full items-center justify-between gap-2 rounded-[2px] border border-divider px-2 py-2 text-left text-label disabled:opacity-50">
          <span className="min-w-0 truncate">{selected?.label ?? "—"}</span>
          <Icon name="chevronDown" className="h-4 w-4 shrink-0 text-muted" />
        </button>
      )}>
        {({ close }) => (
          <div role="group" aria-label={title}>
            {options.map((option) => (
              <button key={option.value} type="button" aria-pressed={option.value === value} className="menu-item" onClick={() => { onChange(option.value); close(); }}>
                {option.label}
              </button>
            ))}
          </div>
        )}
      </Popover>
    </FilterSection>
  );
}

function parentDirectory(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

function getFileExtension(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? path.slice(dot + 1).toLowerCase() : "";
}

function getFileCategory(path: string): FileCategory {
  const ext = getFileExtension(path);
  if (["png", "jpg", "jpeg", "webp", "spriteatlasv2"].includes(ext)) return "image";
  if (["acb", "awb", "hca", "aac", "m4a", "ogg", "wav", "mp3"].includes(ext)) return "audio";
  if (["usm", "mp4", "webm"].includes(ext)) return "video";
  return "data";
}

function fileIcon(file: BundleContent): IconName {
  const cat = getFileCategory(file.path);
  if (cat === "image") return "image";
  if (cat === "audio") return "audio";
  if (cat === "video") return "video";
  return "code";
}

export default function AssetViewer({ locale }: Props) {
  const server = useContentServer(locale, GAME_SERVERS);
  return <AssetBrowser key={server} locale={locale} server={server} />;
}

function AssetBrowser({ locale, server }: Props & { server: GameServer }) {
  const regions = useAssetBrowserQuery<AssetRegion[]>(assetBrowserUrl("regions"));
  const [scope, setScope] = useState({ language: "", snapshot: "" });
  const region = regions.data?.find(item => item.id === GAME_SERVER_PROFILES[server].assetRegion)
    ?? (assetConfig.releaseRoot ? undefined : regions.data?.find(item => item.id === assetConfig.region) ?? regions.data?.[0]);
  const regionServer = serverOfAssetRegion(region?.id) ?? PRIMARY_SERVER;
  const languages = region ? [...new Set([region.default_locale, ...region.locales])] : [];
  const preferred = assetConfig.releaseRoot && locale === "zh-TW" && languages.includes("zh-Hant") ? "zh-Hant" : region?.default_locale;
  const language = region && languages.includes(scope.language) ? scope.language : preferred ?? "";
  const languageNames = useMemo(() => new Intl.DisplayNames([locale], { type: "language" }), [locale]);
  const catalogs = useAssetBrowserQuery<AssetCatalog[]>(region ? assetBrowserUrl("catalogs", { region: region.id, locale: language }) : null);
  const catalog = catalogs.data?.find((item) => item.snapshot === scope.snapshot) ?? defaultCatalog(catalogs.data ?? []);
  const snapshot = catalog?.snapshot ?? "";

  const [navigation, setNavigation] = useState({ snapshot: "", entries: [ROOT], position: 0 });
  const history = navigation.snapshot === snapshot ? navigation.entries : [ROOT];
  const position = navigation.snapshot === snapshot ? navigation.position : 0;
  const location = history[position] ?? ROOT;

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("default");
  const [view, setView] = useState<"list" | "grid">("list");
  const [categoryFilter, setCategoryFilter] = useState<FileCategory>("all");
  const [showTree, setShowTree] = useState(true);
  const [selectedFile, setSelectedFile] = useState<BundleContent | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);

  const [treeCache, setTreeCache] = useState<Record<string, { path: string; name: string }[]>>({});
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(["", "Assets", "Assets/AddressableResources"]));
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(() => new Set());

  const status = useAssetBrowserQuery<BundleScanStatus>(snapshot && !assetConfig.releaseRoot ? assetBrowserUrl("scan/status", { snapshot }) : null, 10000);
  const browseUrl = snapshot ? assetBrowserUrl("browse", {
    snapshot,
    directory: location.directory,
    query,
    offset: location.page * PAGE_SIZE,
    limit: PAGE_SIZE,
    descending: sort === "nameDescending" ? "true" : "false",
    scan: status.data?.scanned ?? 0,
  }) : null;
  const browse = useAssetBrowserQuery<BundleBrowsePage>(browseUrl);

  useEffect(() => {
    if (browse.data?.folders && !browse.data.query) {
      const dir = location.directory;
      setTreeCache((prev) => ({ ...prev, [dir]: browse.data.folders }));
    }
  }, [browse.data?.folders, location.directory]);

  const subfolders = browse.data?.folders ?? treeCache[location.directory] ?? [];
  const rawFiles = browse.data?.files ?? [];

  const filteredFiles = useMemo(() => {
    if (categoryFilter === "all") return rawFiles;
    if (categoryFilter === "folder") return [];
    return rawFiles.filter((f) => getFileCategory(f.path) === categoryFilter);
  }, [rawFiles, categoryFilter]);

  const displayedFolders = useMemo(() => {
    if (categoryFilter === "all" || categoryFilter === "folder") return subfolders;
    return [];
  }, [subfolders, categoryFilter]);

  const fileCount = browse.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(fileCount / PAGE_SIZE));
  const page = Math.min(location.page, pageCount - 1);

  useEffect(() => {
    if (!location.directory) return;
    const parts = location.directory.split("/").filter(Boolean);
    const pathsToExpand: string[] = [""];
    let curr = "";
    for (const part of parts) {
      curr = curr ? `${curr}/${part}` : part;
      pathsToExpand.push(curr);
    }
    setExpandedPaths((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const p of pathsToExpand) {
        if (!next.has(p)) {
          next.add(p);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [location.directory]);

  const toggleExpand = async (folderPath: string) => {
    if (expandedPaths.has(folderPath)) {
      setExpandedPaths((prev) => {
        const next = new Set(prev);
        next.delete(folderPath);
        return next;
      });
      return;
    }

    setExpandedPaths((prev) => new Set(prev).add(folderPath));

    if (!treeCache[folderPath] && snapshot) {
      setLoadingPaths((prev) => new Set(prev).add(folderPath));
      try {
        const res = await fetchAssetBrowser<BundleBrowsePage>(
          assetBrowserUrl("browse", { snapshot, directory: folderPath, offset: 0, limit: 0 }),
          new AbortController().signal,
        );
        setTreeCache((prev) => ({ ...prev, [folderPath]: res.folders }));
      } catch {
      } finally {
        setLoadingPaths((prev) => {
          const next = new Set(prev);
          next.delete(folderPath);
          return next;
        });
      }
    }
  };

  const clearSearch = () => { setQuery(""); };
  const navigate = (next: Location) => {
    setNavigation({ snapshot, entries: [...history.slice(0, position + 1), next], position: position + 1 });
    clearSearch();
  };
  const changePage = (next: number) => setNavigation({ snapshot, entries: history.map((entry, i) => i === position ? { ...entry, page: next } : entry), position });
  const travel = (next: number) => { setNavigation({ snapshot, entries: history, position: next }); clearSearch(); };
  const changeScope = (next: typeof scope) => { setScope(next); setTreeCache({}); clearSearch(); };
  const resetFilters = () => { setQuery(""); setSort("default"); setCategoryFilter("all"); changePage(0); };
  const setSearch = (value: string) => { setQuery(value); changePage(0); };

  const crumbs = location.directory.split("/").filter(Boolean).map((name, index, parts) => ({
    name,
    directory: parts.slice(0, index + 1).join("/"),
  }));

  const copyCurrentPath = async () => {
    try {
      await navigator.clipboard.writeText(location.directory || "/");
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 2000);
    } catch {
    }
  };

  const hasFilters = Boolean(query || sort !== "default" || categoryFilter !== "all");
  const scanIncomplete = Boolean(status.data && status.data.scanned < status.data.total);

  const filterContent = (
    <BaseFilters
      locale={locale}
      sort={{
        label: t(locale, "assetBrowser.sort"), value: sort,
        defaultOption: { value: "default", label: t(locale, "sorting.default") },
        options: [{ value: "name", reverseValue: "nameDescending", label: t(locale, "assetBrowser.name"), initialDirection: "asc" }],
        ascendingLabel: t(locale, "sorting.ascending"), descendingLabel: t(locale, "sorting.descending"),
        onChange: (value) => { setSort(value); changePage(0); },
      }}
      variant="plain"
      title={t(locale, "assetBrowser.filterTitle")}
      searchValue={query}
      onSearchChange={setSearch}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "assetBrowser.searchPlaceholder")}
      hasActiveFilters={hasFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <ScopeSelect title={t(locale, "assetBrowser.language")} value={language} options={languages.map((value) => ({ value, label: languageNames.of(value) ?? value }))} onChange={(value) => changeScope({ language: value, snapshot: "" })} />
      <ScopeSelect title={t(locale, "assetBrowser.snapshot")} value={snapshot} options={(catalogs.data ?? []).map((item) => ({ value: item.snapshot, label: `${item.version}${item.created ? ` · ${new Date(item.created * 1000).toLocaleString(locale)}` : ""}${item.current ? ` · ${t(locale, "assetBrowser.current")}` : ""}` }))} onChange={(value) => changeScope({ language, snapshot: value })} />
    </BaseFilters>
  );
  useQuickFilter(t(locale, "assetBrowser.filterTitle"), filterContent, [locale, query, sort, region, language, catalog, regions.data, catalogs.data, navigation]);

  const loading = regions.status === "loading" || (Boolean(region) && catalogs.status === "loading") || (Boolean(catalog) && browse.status === "loading");
  const failed = regions.status === "error" ? regions : catalogs.status === "error" ? catalogs : catalog && browse.status === "error" ? browse : null;
  const emptyMessage = !region ? "assetBrowser.noLanguages" : !catalog ? "assetBrowser.noCatalogs" : hasFilters ? "assetBrowser.noMatches" : scanIncomplete ? status.data?.failed ? "assetBrowser.scanIncomplete" : "assetBrowser.scanPending" : "assetBrowser.emptyFolder";
  const refresh = () => { if (failed) failed.reload(); else { regions.reload(); catalogs.reload(); status.reload(); browse.reload(); } };

  return (
    <section className="min-w-0 text-ink" aria-label={t(locale, "assetBrowser.title")}>
      <div className="paper overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-1">
          <div className="flex shrink-0 items-center">
            <ToolButton icon="sidebar" label={t(locale, "assetBrowser.toggleTree")} active={showTree} onClick={() => setShowTree((v) => !v)} />
            <ToolButton icon="back" label={t(locale, "assetBrowser.back")} onClick={() => travel(position - 1)} disabled={position === 0} />
            <ToolButton icon="forward" label={t(locale, "assetBrowser.forward")} onClick={() => travel(position + 1)} disabled={position >= history.length - 1} />
            <ToolButton icon="up" label={t(locale, "assetBrowser.up")} onClick={() => navigate({ directory: parentDirectory(location.directory), page: 0 })} disabled={!location.directory} />
            <ToolButton icon="refresh" label={t(locale, "actions.refresh")} onClick={refresh} />
          </div>

          <div className="order-last flex min-w-0 basis-full items-center gap-1 overflow-x-auto whitespace-nowrap text-caption lg:order-none lg:flex-1">
            <button
              type="button"
              className={`${pathButton} flex shrink-0 items-center gap-1`}
              onClick={() => navigate(ROOT)}
            >
              <Icon name="home" />
              <span>{t(locale, "assetBrowser.root")}</span>
            </button>
            {crumbs.map((crumb, index) => (
              <span key={crumb.directory} className="flex shrink-0 items-center gap-1">
                <span aria-hidden="true" className="text-muted">/</span>
                <button
                  type="button"
                  className={`${pathButton} max-w-48 truncate ${index === crumbs.length - 1 ? "font-medium text-primary" : ""}`}
                  title={crumb.name}
                  onClick={() => navigate({ directory: crumb.directory, page: 0 })}
                >
                  {crumb.name}
                </button>
              </span>
            ))}
            <button
              type="button"
              className="icon-button icon-button-small ml-1"
              title={t(locale, copiedPath ? "assetBrowser.copied" : "assetBrowser.copy")}
              aria-label={t(locale, copiedPath ? "assetBrowser.copied" : "assetBrowser.copy")}
              onClick={copyCurrentPath}
            >
              <Icon name={copiedPath ? "check" : "copy"} className={copiedPath ? "text-primary" : ""} fit />
            </button>
          </div>

          <div className="ml-auto flex min-w-0 flex-1 basis-72 items-center justify-end gap-2 sm:max-w-md">
            <div className="relative min-w-0 flex-1">
              <input
                type="search"
                value={query}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={t(locale, "assetBrowser.search")}
                placeholder={t(locale, "assetBrowser.searchPlaceholder")}
                className="text-field h-10 pl-8 pr-9 [&::-webkit-search-cancel-button]:hidden"
              />
              <span className="pointer-events-none absolute inset-y-0 left-2 grid place-items-center text-muted">
                <Icon name="search" className="h-3.5 w-3.5" />
              </span>
              {query && (
                <button type="button" onClick={() => setSearch("")} className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted hover:text-ink" aria-label={t(locale, "assetBrowser.clear")}>
                  <Icon name="close" className="h-3 w-3" />
                </button>
              )}
            </div>
            <CollectionViewSwitch locale={locale} views={["grid", "list"] as const} value={view} onChange={setView} labels={{ grid: t(locale, "assetBrowser.grid"), list: t(locale, "assetBrowser.list") }} />
            <CollectionFilter locale={locale} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider p-2 text-caption text-muted">
          <span className="flex items-center gap-2">
            <span>{language ? languageNames.of(language) ?? language : ""}</span>
            {catalog && <span>· {catalog.version}{catalog.created ? ` (${new Date(catalog.created * 1000).toLocaleDateString(locale)})` : ""}</span>}
          </span>
          {status.data && (
            <span role="status">
              {t(locale, "assetBrowser.scanProgress", { scanned: status.data.scanned, total: status.data.total })}
              {status.data.failed > 0 && ` · ${t(locale, "assetBrowser.scanFailed", { count: status.data.failed })}`}
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-col md:min-h-[28rem] md:flex-row">
          {showTree && (
            <aside className="w-full shrink-0 border-b border-divider md:w-52 md:border-b-0 md:border-r lg:w-64" aria-label={t(locale, "assetBrowser.directoryTree")}>
              <div className="flex items-center justify-between border-b border-divider px-3 py-2 text-caption text-muted">
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <Icon name="folder" className="text-primary" />
                  <span>{t(locale, "assetBrowser.directoryTree")}</span>
                </span>
                <button type="button" onClick={() => navigate(ROOT)} className="button button-flat button-small -my-1.5">
                  {t(locale, "assetBrowser.root")}
                </button>
              </div>
              <div className="max-h-44 overflow-y-auto p-1 text-caption md:max-h-[36rem]">
                <TreeNode
                  locale={locale}
                  name={t(locale, "assetBrowser.root")}
                  path=""
                  currentDirectory={location.directory}
                  treeCache={treeCache}
                  expandedPaths={expandedPaths}
                  loadingPaths={loadingPaths}
                  onToggleExpand={toggleExpand}
                  onSelect={(dir) => navigate({ directory: dir, page: 0 })}
                  depth={0}
                />
              </div>
            </aside>
          )}

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="min-w-0">
              <div className="tabs" role="group" aria-label={t(locale, "assetBrowser.files")}>
                {(["all", "folder", "image", "audio", "video", "data"] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    aria-pressed={categoryFilter === cat}
                    className="tab"
                  >
                    {t(locale, `assetBrowser.kinds.${cat === "data" ? "text" : cat}`)}
                    {cat === "all" ? ` (${subfolders.length + fileCount})` : cat === "folder" ? ` (${subfolders.length})` : ""}
                  </button>
                ))}
              </div>
            </div>

            {failed ? (
              <div role="alert" className="my-auto space-y-2 p-4 text-center">
                <p className="font-medium">{t(locale, "assetBrowser.loadError")}</p>
                <p className="text-sm text-muted">{t(locale, failed.error instanceof AssetBrowserError && failed.error.status === 404 ? "assetBrowser.notAvailable" : "assetBrowser.loadErrorHint")}</p>
                <button type="button" className="button button-outline" onClick={failed.reload}>{t(locale, "assetBrowser.retry")}</button>
              </div>
            ) : loading ? (
              <SiriusLoader locale={locale} label={t(locale, "assetBrowser.loading")} className="my-auto min-h-40 text-muted" />
            ) : !displayedFolders.length && !filteredFiles.length ? (
              <div className="my-auto flex min-h-40 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted">
                <p>{t(locale, emptyMessage)}</p>
                {hasFilters && <button type="button" className="button button-outline" onClick={resetFilters}>{t(locale, "filter.reset")}</button>}
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                {view === "list" && (
                  <div aria-hidden="true" className="flex justify-between gap-2 border-b border-divider p-2 text-caption text-muted sm:px-4">
                    <span>{t(locale, "assetBrowser.name")}</span>
                    <span>{t(locale, "assetBrowser.resourceType")}</span>
                  </div>
                )}
                <ul className={view === "list" ? "divide-y divide-divider" : "grid grid-cols-[repeat(auto-fill,minmax(min(100%,8rem),1fr))] gap-2 p-2"}>
                  {displayedFolders.map((folder) => (
                    <li key={`folder:${folder.path}`} className="min-w-0">
                      <AssetEntry
                        view={view}
                        icon="folder"
                        name={folder.name}
                        kind={t(locale, "assetBrowser.kinds.folder")}
                        onClick={() => navigate({ directory: folder.path, page: 0 })}
                      />
                    </li>
                  ))}
                  {filteredFiles.map((file, index) => {
                    const preview = getAssetBrowserPreview(file, locale, regionServer);
                    return (
                      <li key={`file:${file.bundle_id}:${file.path}:${file.path_id}:${index}`} className="min-w-0">
                        <AssetEntry
                          view={view}
                          icon={fileIcon(file)}
                          thumbnail={preview?.type === "image" ? preview.url : undefined}
                          name={file.path.split("/").pop() || file.path}
                          path={query ? file.path : undefined}
                          kind={getFileExtension(file.path).toUpperCase() || file.kind}
                          onClick={() => setSelectedFile(file)}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-divider bg-subtle p-2 text-caption text-muted">
              <span aria-live="polite">
                {t(locale, "assetBrowser.itemCount", { count: subfolders.length + fileCount })}
              </span>
              {fileCount > PAGE_SIZE && (
                <nav aria-label={t(locale, "assetBrowser.pagination")} className="flex flex-wrap items-center gap-2">
                  <span>{t(locale, "assetBrowser.range", { from: page * PAGE_SIZE + 1, to: Math.min((page + 1) * PAGE_SIZE, fileCount), total: fileCount })}</span>
                  <button type="button" className="button button-flat button-small" disabled={page === 0} onClick={() => changePage(page - 1)}>{t(locale, "assetBrowser.previous")}</button>
                  <button type="button" className="button button-flat button-small" disabled={page >= pageCount - 1} onClick={() => changePage(page + 1)}>{t(locale, "assetBrowser.next")}</button>
                </nav>
              )}
            </div>
          </div>
        </div>
      </div>

      <ContentDetails
        isOpen={Boolean(selectedFile)}
        locale={locale}
        server={regionServer}
        file={selectedFile}
        onDependency={(id) => { setSelectedFile(null); navigate(ROOT); setCategoryFilter("all"); setQuery(id); }}
        onClose={() => setSelectedFile(null)}
      />
    </section>
  );
}

interface AssetEntryProps {
  view: "grid" | "list";
  icon: IconName;
  thumbnail?: string | undefined;
  name: string;
  path?: string | undefined;
  kind: string;
  onClick: () => void;
}

function AssetEntry({ view, icon, thumbnail, name, path, kind, onClick }: AssetEntryProps) {
  const grid = view === "grid";
  return (
    <button
      type="button"
      title={path || name}
      onClick={onClick}
      className={`interactive flex h-full w-full min-w-0 items-center gap-2 text-left ${grid ? "flex-col p-2" : "px-2 py-1 sm:px-4"}`}
    >
      <span className={`grid shrink-0 place-items-center overflow-hidden rounded-[2px] ${grid ? "h-24 w-full bg-subtle" : "size-10"}`}>
        {thumbnail ? (
          <img src={thumbnail} alt="" loading="lazy" className="size-full object-contain" />
        ) : (
          <Icon name={icon} className={`${grid ? "h-9 w-9" : "h-5 w-5"} ${icon === "folder" ? "text-primary" : "text-muted"}`} />
        )}
      </span>
      <span className="w-full min-w-0 flex-1">
        <span className="block truncate text-sm">{name}</span>
        {path && <span className="block truncate text-caption text-muted">{path}</span>}
      </span>
      <span className="max-w-full truncate text-caption text-muted">{kind}</span>
    </button>
  );
}

function TreeNode({
  locale,
  name,
  path,
  currentDirectory,
  treeCache,
  expandedPaths,
  loadingPaths,
  onToggleExpand,
  onSelect,
  depth,
}: {
  locale: AppLocale;
  name: string;
  path: string;
  currentDirectory: string;
  treeCache: Record<string, { path: string; name: string }[]>;
  expandedPaths: Set<string>;
  loadingPaths: Set<string>;
  onToggleExpand: (path: string) => void;
  onSelect: (path: string) => void;
  depth: number;
}) {
  const isExpanded = expandedPaths.has(path);
  const isLoading = loadingPaths.has(path);
  const isActive = currentDirectory === path;
  const children = treeCache[path];

  return (
    <div>
      <div
        className={`flex items-center rounded-[2px] pr-2 ${isActive ? "bg-primary-light font-medium text-primary-text" : "hover:bg-paper"}`}
        style={{ paddingLeft: `${Math.min(depth * 12, 96)}px` }}
      >
        <button
          type="button"
          onClick={() => onToggleExpand(path)}
          className="grid size-8 shrink-0 place-items-center text-muted hover:text-ink"
          aria-expanded={isExpanded}
          aria-label={`${t(locale, isExpanded ? "assetBrowser.collapse" : "assetBrowser.expand")} ${name}`}
        >
          {isLoading ? (
            <SiriusIcon className="h-2.5 w-2.5" />
          ) : (
            <Icon name={isExpanded ? "chevronDown" : "chevronRight"} className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={() => onSelect(path)}
          aria-current={isActive ? "location" : undefined}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-2 truncate text-left"
          title={name}
        >
          <Icon name={isExpanded ? "folderOpen" : "folder"} className="h-4 w-4 shrink-0 text-primary" />
          <span className="truncate">{name}</span>
        </button>
      </div>

      {isExpanded && children && (
        <div className="space-y-0.5">
          {children.map((child) => (
            <TreeNode
              locale={locale}
              key={child.path}
              name={child.name}
              path={child.path}
              currentDirectory={currentDirectory}
              treeCache={treeCache}
              expandedPaths={expandedPaths}
              loadingPaths={loadingPaths}
              onToggleExpand={onToggleExpand}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ContentDetails({
  isOpen,
  locale,
  file,
  onClose,
  onDependency,
  server,
}: Props & { isOpen: boolean; file: BundleContent | null; onClose: () => void; onDependency: (id: string) => void; server: GameServer }) {
  const [copyPathState, setCopyPathState] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const preview = file ? getAssetBrowserPreview(file, locale, server) : null;

  const copyPath = async () => {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.path);
      setCopyPathState(true);
      setTimeout(() => setCopyPathState(false), 2000);
    } catch {
    }
  };

  const handleDownload = async (url: string, filename: string) => {
    setDownloading(true);
    try {
      await downloadAssetFile(url, filename);
    } finally {
      setDownloading(false);
    }
  };

  const previewFileName = useMemo(() => {
    if (!preview?.url) return "";
    try {
      const urlObj = new URL(preview.url);
      const name = urlObj.pathname.split("/").filter(Boolean).pop();
      return name ? decodeURIComponent(name) : "download";
    } catch {
      return preview.url.split("/").pop() || "download";
    }
  }, [preview?.url]);

  return (
    <Modal isOpen={isOpen && Boolean(file)} onClose={onClose} title={t(locale, "assetBrowser.fileDetails")} closeLabel={t(locale, "actions.close")} size="lg">
      {file && (
        <div className="min-w-0 space-y-2">
          {preview?.type === "image" ? (
            <img src={preview.url} alt={file.path} className="transparency-grid mx-auto max-h-80 max-w-full object-contain" />
          ) : preview?.type === "audio" ? (
            <audio controls src={preview.url} className="w-full" />
          ) : preview?.type === "video" ? (
            <video controls preload="metadata" playsInline src={preview.url} className="mx-auto max-h-80 w-full bg-black" />
          ) : preview ? null : (
            <p className="py-2 text-sm text-muted">{t(locale, "assetBrowser.previewUnavailable")}</p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {(preview?.type === "image" || preview?.type === "video") && (
              <a href={preview.url} target="_blank" rel="noreferrer" className="button button-flat">
                {t(locale, preview.type === "image" ? "assetBrowser.openImage" : "assetBrowser.openVideo")} ↗
              </a>
            )}
            <button type="button" className="button button-flat" onClick={copyPath} aria-live="polite">
              <Icon name={copyPathState ? "check" : "copy"} fit />
              {t(locale, copyPathState ? "assetBrowser.copied" : "assetBrowser.copy")}
            </button>
            {preview && (
              <button type="button" disabled={downloading} className="button button-primary" onClick={() => handleDownload(preview.url, previewFileName)}>
                <Icon name="download" fit />
                {t(locale, downloading ? "assetBrowser.downloading" : "assetBrowser.download")}
              </button>
            )}
          </div>
          <dl className="divide-y divide-divider border-t border-divider text-caption">
            <div className="grid gap-1 py-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-muted">{t(locale, "assetBrowser.fileKey")}</dt>
              <dd className="min-w-0 break-all font-mono select-text">{file.path}</dd>
            </div>
            <div className="grid gap-1 py-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-muted">{t(locale, "assetBrowser.resourceType")}</dt>
              <dd className="min-w-0 font-medium">{file.published?.media_type || getFileExtension(file.path).toUpperCase() || file.kind}</dd>
            </div>
            {file.published && (
              <>
                <div className="grid gap-1 py-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
                  <dt className="text-muted">{t(locale, "assetBrowser.size")}</dt>
                  <dd>{formatAssetBytes(file.published.bytes)}</dd>
                </div>
                <div className="grid gap-1 py-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
                  <dt className="text-muted">{t(locale, "assetBrowser.downloadHash")}</dt>
                  <dd className="break-all font-mono select-text">{file.published.sha256}</dd>
                </div>
                {file.published.dependencies.length > 0 && (
                  <div className="grid gap-1 py-2 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
                    <dt className="text-muted">{t(locale, "assetBrowser.archiveId")}</dt>
                    <dd>
                      {file.published.dependencies.map(id => (
                        <button key={id} type="button" className="block break-all text-left font-mono text-primary underline" onClick={() => onDependency(id)}>{id}</button>
                      ))}
                      <p className="text-muted">{t(locale, "assetBrowser.dependenciesHint")}</p>
                    </dd>
                  </div>
                )}
              </>
            )}
          </dl>
        </div>
      )}
    </Modal>
  );
}
