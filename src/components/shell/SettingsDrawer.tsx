"use client";

import { useCallback, useEffect, useId, useMemo, useState, type ReactNode, type SyntheticEvent } from "react";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import MenuItem from "@mui/material/MenuItem";
import SwipeableDrawer from "@mui/material/SwipeableDrawer";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import AccentColorPicker, { buildAccentCatalogue, findSelectedAccentChoice } from "@/components/shared/AccentColorPicker";
import { Icon, type IconName } from "@/components/shared/icons";
import PrimaryTabs from "@/components/shared/PrimaryTabs";
import type { AppLocale } from "@/config/locales";
import { LOCALE_LABELS, SUPPORTED_LOCALES, flagIconSrc } from "@/config/locales";
import { GAME_SERVER_PROFILES, GAME_SERVERS, flagIconSrc as serverFlagIconSrc } from "@/config/servers";
import { switchLocalePath } from "@/i18n/routing";
import { t } from "@/i18n";
import {
  CACHE_CATEGORIES,
  clearAllCaches,
  clearCacheCategory,
  getCacheOverview,
  isBrowserCacheAvailable,
  type CacheCategory,
  type CacheOverview,
} from "@/lib/cache/usage";
import { formatBytes } from "@/lib/format/bytes";
import { defaultGameServer } from "@/lib/game-api/server";
import type { ThemeBandColor } from "@/lib/masterdata/build-settings";
import {
  fetchLiveMasterDataVersion,
  forceRefreshMasterDataAndReload,
  formatMasterDataVersionLabel,
  getDocumentRegionVersions,
  getLocalServerMasterDataVersion,
  type LiveMasterDataVersionPayload,
} from "@/lib/masterdata/client-version";
import { getForceJapaneseTitles, setForceJapaneseTitles, SONG_TITLE_PREFERENCE_EVENT } from "@/lib/music/title-preference";
import { useOverlay } from "@/lib/overlay/use-overlay";
import { useOverlayLayer } from "@/lib/overlay/use-overlay-layer";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import { DENSITIES, GAME_SERVER_SETTINGS } from "@/lib/settings/schema";
import { useSettings } from "@/lib/settings/use-settings";
import type { AppSettings } from "@/types/settings";

interface SettingsDrawerProps {
  locale: AppLocale;
  pathname: string;
  bands?: ThemeBandColor[];
}

type SettingsTab = "appearance" | "content" | "data";
const SETTINGS_TABS: readonly { key: SettingsTab; icon: IconName }[] = [
  { key: "appearance", icon: "palette" },
  { key: "content", icon: "tune" },
  { key: "data", icon: "database" },
];

const COLOR_SCHEME_ICONS: Record<AppSettings["colorScheme"], IconName> = { system: "monitor", light: "sun", dark: "moon" };

function SettingsDrawer({ locale, pathname, bands = [] }: SettingsDrawerProps) {
  const { isOpen, close } = useOverlay("settings");
  const [tab, setTab] = useState<SettingsTab>("appearance");
  const id = useId();
  const titleId = `${id}-title`;
  const isTop = useOverlayLayer(`settings-${id}`, isOpen, close);

  return (
    <SwipeableDrawer
      anchor="right"
      open={isOpen}
      disableSwipeToOpen
      onOpen={() => undefined}
      onClose={(event?: SyntheticEvent<unknown>) => {
        if (event?.type === "keydown" && !isTop()) return;
        close();
      }}
      ModalProps={{ keepMounted: false }}
      slotProps={{ paper: { role: "dialog", "aria-modal": true, "aria-labelledby": titleId, sx: { width: "min(100vw, 440px)" } } }}
    >
      <div className="flex h-[var(--app-bar-height)] shrink-0 items-center gap-2 pl-4 pr-2">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-heading text-ink">{t(locale, "settings.title")}</h2>
        <IconButton aria-label={t(locale, "actions.close")} onClick={close}>
          <Icon name="close" />
        </IconButton>
      </div>
      <PrimaryTabs
        tabs={SETTINGS_TABS.map(({ key, icon }) => ({ value: key, label: t(locale, `settings.tabs.${key}`), icon: <Icon name={icon} /> }))}
        value={tab}
        onChange={setTab}
        label={t(locale, "settings.tabs.label")}
        tabId={(key) => `${id}-${key}-tab`}
        panelId={`${id}-panel`}
        className="shrink-0"
      />
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${tab}-tab`}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4"
      >
        {tab === "appearance" ? <AppearanceSettings locale={locale} pathname={pathname} bands={bands} />
          : tab === "content" ? <ContentSettings locale={locale} />
          : <DataSettings locale={locale} />}
      </div>
    </SwipeableDrawer>
  );
}

const flag = (src: string) => <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async" className="h-5 w-5 shrink-0 rounded-full" />;

/** How the site looks: color scheme, theme color, density, and the interface language. */
export function AppearanceSettings({ locale, pathname, bands = [] }: SettingsDrawerProps) {
  const { settings, updateSettings } = useSettings();
  const update = (patch: Partial<AppSettings>) => updateSettings(patch);
  const assetUrl = useAssetUrl();
  const defaultLabel = t(locale, "settings.accent.default");
  const catalogue = useMemo(
    () => buildAccentCatalogue({ defaultLabel, bands, resolveAssetUrl: assetUrl }),
    [defaultLabel, bands, assetUrl],
  );
  const accent = findSelectedAccentChoice(catalogue, settings.accentColor);

  return (
    <div className="space-y-6">
      <Section title={t(locale, "settings.colorScheme")}>
        <Segmented
          label={t(locale, "settings.colorScheme")}
          value={settings.colorScheme}
          options={["system", "light", "dark"] as const}
          optionLabel={(value) => t(locale, `settings.options.${value}`)}
          optionIcon={(value) => COLOR_SCHEME_ICONS[value]}
          onChange={(colorScheme) => update({ colorScheme })}
        />
      </Section>

      <Section
        title={t(locale, "settings.accent.title")}
        aside={accent && (
          <span aria-hidden="true" className="flex min-w-0 max-w-[70%] items-center gap-2 text-sm text-muted">
            <span className="h-4 w-4 shrink-0 rounded-full border border-divider/60" style={{ background: accent.color }} />
            <span className="truncate">{accent.displayLabel}</span>
          </span>
        )}
      >
        <AccentColorPicker
          label={t(locale, "settings.accent.title")}
          catalogue={catalogue}
          value={settings.accentColor}
          onChange={(accentColor) => update({ accentColor })}
        />
      </Section>

      <Section title={t(locale, "settings.density.title")}>
        <Segmented
          label={t(locale, "settings.density.title")}
          value={settings.density}
          options={DENSITIES}
          optionLabel={(value) => t(locale, `settings.density.${value}`)}
          onChange={(density) => update({ density })}
        />
      </Section>

      <Section title={t(locale, "settings.language")}>
        <TextField
          select
          fullWidth
          size="small"
          value={locale}
          onChange={(event) => {
            const next = event.target.value as AppLocale;
            if (next !== locale) window.location.href = switchLocalePath(pathname, next);
          }}
          slotProps={{
            select: { IconComponent: SelectChevron, renderValue: (value) => <span className="flex items-center gap-3">{flag(flagIconSrc(value as AppLocale))}{LOCALE_LABELS[value as AppLocale]}</span> },
            htmlInput: { "aria-label": t(locale, "settings.language") },
          }}
        >
          {SUPPORTED_LOCALES.map((item) => (
            <MenuItem key={item} value={item} lang={item}>
              <ListItemIcon>{flag(flagIconSrc(item))}</ListItemIcon>
              {LOCALE_LABELS[item]}
            </MenuItem>
          ))}
        </TextField>
        <p className="mt-2 text-caption text-muted">{t(locale, "settings.machineTranslationNotice")}</p>
      </Section>
    </div>
  );
}

export function ContentSettings({ locale }: { locale: AppLocale }) {
  const { settings, updateSettings } = useSettings();
  const serverFlag = (value: AppSettings["gameServer"]) => flag(serverFlagIconSrc(value === "auto" ? defaultGameServer(locale) : value));
  const serverLabel = (value: AppSettings["gameServer"]) =>
    value === "auto"
      ? t(locale, "settings.gameServerAuto", { server: t(locale, `gameServer.names.${defaultGameServer(locale)}`) })
      : t(locale, `gameServer.names.${value}`);

  return (
    <div className="space-y-6">
      <Section title={t(locale, "settings.gameServer")}>
        <TextField
          select
          fullWidth
          size="small"
          value={settings.gameServer}
          onChange={(event) => updateSettings({ gameServer: event.target.value as AppSettings["gameServer"] })}
          slotProps={{
            select: { IconComponent: SelectChevron, renderValue: (value) => <span className="flex items-center gap-3">{serverFlag(value as AppSettings["gameServer"])}{serverLabel(value as AppSettings["gameServer"])}</span> },
            htmlInput: { "aria-label": t(locale, "settings.gameServer") },
          }}
        >
          {GAME_SERVER_SETTINGS.map((item) => (
            <MenuItem key={item} value={item}>
              <ListItemIcon>{serverFlag(item)}</ListItemIcon>
              {serverLabel(item)}
            </MenuItem>
          ))}
        </TextField>
      </Section>

      <Section title={t(locale, "settings.songTitles.title")}>
        <JapaneseTitlesToggle locale={locale} />
      </Section>
    </div>
  );
}

function MasterDataVersionSection({ locale }: { locale: AppLocale }) {
  const { settings } = useSettings();
  const activeServer = settings.gameServer === "auto" ? defaultGameServer(locale) : settings.gameServer;
  const activeRegion = GAME_SERVER_PROFILES[activeServer].masterdataRegion;

  const [checking, setChecking] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveInfo, setLiveInfo] = useState<LiveMasterDataVersionPayload | null>(null);
  const [docRegions] = useState<Record<string, string>>(getDocumentRegionVersions);
  const [localServerRaw] = useState<string | null>(() => getLocalServerMasterDataVersion(activeServer));

  useEffect(() => {
    const controller = new AbortController();
    setChecking(true);
    fetchLiveMasterDataVersion(controller.signal)
      .then((payload) => {
        if (!controller.signal.aborted) setLiveInfo(payload);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLiveInfo(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => controller.abort();
  }, []);

  const cloudRegionInfo = liveInfo?.regions?.[activeRegion];
  const cloudRaw = cloudRegionInfo?.version ?? null;
  const currentLocalRaw = getLocalServerMasterDataVersion(activeServer) ?? localServerRaw;
  const cloudLabel = formatMasterDataVersionLabel(cloudRaw, cloudRegionInfo?.resource_version);
  const localLabel = formatMasterDataVersionLabel(
    currentLocalRaw,
    currentLocalRaw && currentLocalRaw === cloudRaw ? cloudRegionInfo?.resource_version : null,
  );
  const hasUpdate = Boolean(cloudRaw && currentLocalRaw && cloudRaw !== currentLocalRaw);
  const isUpToDate = Boolean(cloudRaw && currentLocalRaw && cloudRaw === currentLocalRaw);

  const handleForceRefresh = async () => {
    setRefreshing(true);
    try {
      await forceRefreshMasterDataAndReload();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Section
      title={t(locale, "settings.data.versionTitle")}
      aside={
        <span className="flex items-center gap-1.5 text-caption text-muted">
          {flag(serverFlagIconSrc(activeServer))}
          <span>{t(locale, `gameServer.names.${activeServer}`)}</span>
        </span>
      }
    >
      <div className="rounded bg-subtle p-4">
        <dl className="space-y-2.5 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t(locale, "settings.data.cloudVersion")}</dt>
            <dd className="truncate font-mono text-label text-ink" title={cloudRaw ?? undefined}>
              {checking
                ? t(locale, "settings.data.checking")
                : cloudLabel || t(locale, "settings.data.loadFailed")}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t(locale, "settings.data.localVersion")}</dt>
            <dd
              className={`flex min-w-0 items-center gap-1.5 font-mono text-label ${
                hasUpdate ? "font-medium text-tertiary" : "text-ink"
              }`}
              title={currentLocalRaw ?? undefined}
            >
              <span className="truncate">{localLabel || "—"}</span>
              {isUpToDate && (
                <span className="inline-flex shrink-0 items-center gap-0.5 bg-primary/12 px-2 py-0.5 font-sans text-caption text-primary">
                  <Icon name="check" className="h-3.5 w-3.5" />
                  {t(locale, "settings.data.upToDate")}
                </span>
              )}
              {hasUpdate && (
                <span className="inline-flex shrink-0 items-center bg-tertiary-light px-2 py-0.5 font-sans text-caption text-tertiary-text">
                  {t(locale, "settings.data.updateAvailable")}
                </span>
              )}
            </dd>
          </div>
        </dl>

        <div className="mt-3 border-t border-divider/50 pt-3">
          <p className="mb-2 text-caption text-muted">{t(locale, "settings.data.allServers")}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {GAME_SERVERS.map((srv) => {
              const regionKey = GAME_SERVER_PROFILES[srv].masterdataRegion;
              const info = liveInfo?.regions?.[regionKey];
              const ver = info?.version ?? docRegions[regionKey] ?? null;
              const short = formatMasterDataVersionLabel(ver, info?.resource_version);
              return (
                <div key={srv} className="flex min-w-0 items-center gap-2 py-1.5" title={ver ?? undefined}>
                  {flag(serverFlagIconSrc(srv))}
                  <span className="shrink-0 text-caption text-muted">{t(locale, `gameServer.short.${srv}`)}</span>
                  <span className="min-w-0 flex-1 truncate text-right font-mono text-caption text-ink">
                    {short || (checking ? "…" : "—")}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <p className="mt-3 text-caption text-muted [text-wrap:pretty]">
          {t(locale, "settings.data.versionHint")}
        </p>

        <Button
          variant="outlined"
          fullWidth
          className="mt-4"
          disabled={refreshing || checking}
          onClick={() => void handleForceRefresh()}
          startIcon={<Icon name="refresh" className={`h-[18px] w-[18px] ${refreshing ? "animate-spin" : ""}`} />}
        >
          {t(locale, refreshing ? "settings.data.refreshing" : "settings.data.refreshNow")}
        </Button>
      </div>
    </Section>
  );
}

/** What the browser keeps for the site, by what the files are, each kind clearable. */
function DataSettings({ locale }: { locale: AppLocale }) {
  const [available] = useState(isBrowserCacheAvailable);
  const [overview, setOverview] = useState<CacheOverview | null>(null);
  const [busy, setBusy] = useState<CacheCategory | "all" | null>(null);
  // The category under the pointer, on the bar or in the list: its segment and its row stand out together.
  const [active, setActive] = useState<CacheCategory | null>(null);

  const refresh = useCallback(() => getCacheOverview().then(setOverview), []);
  useEffect(() => {
    if (available) void refresh();
  }, [available, refresh]);

  const clear = async (target: CacheCategory | "all") => {
    setBusy(target);
    try {
      await (target === "all" ? clearAllCaches() : clearCacheCategory(target));
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const files = (count: number) => t(locale, "settings.data.fileCount", { count: count.toLocaleString(locale) });

  return (
    <div className="space-y-6">
      <MasterDataVersionSection locale={locale} />

      <Section title={t(locale, "settings.data.cacheTitle")}>
      {!available ? (
        <p className="text-sm text-muted [text-wrap:pretty]">{t(locale, "settings.data.unavailable")}</p>
      ) : !overview ? (
        <p className="text-sm text-muted">{t(locale, "settings.data.calculating")}</p>
      ) : (
        <>
          <div className="rounded bg-subtle p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-label text-muted">{t(locale, "settings.data.total")}</span>
              <span className="text-caption text-muted">{files(overview.total.entries)}</span>
            </div>
            <p className="mt-1 font-[var(--mn-font-display)] text-heading text-ink">{formatBytes(overview.total.bytes)}</p>
            <CacheBreakdown locale={locale} overview={overview} active={active} onActive={setActive} />
          </div>

          <ul className="mt-3 divide-y divide-divider">
            {CACHE_CATEGORIES.map((category) => {
              const usage = overview.categories[category];
              return (
                <li
                  key={category}
                  onMouseEnter={() => setActive(category)}
                  onMouseLeave={() => setActive(null)}
                  className={`flex items-center gap-3 py-3 ${active === category ? "bg-subtle" : ""}`}
                >
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: `var(--mn-cache-${category})` }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-label text-ink">{t(locale, `settings.data.categories.${category}`)}</p>
                    <p className="line-clamp-2 text-caption text-muted [text-wrap:pretty]">{t(locale, `settings.data.categoryHints.${category}`)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-label text-ink">{formatBytes(usage.bytes)}</p>
                    <p className="text-caption text-muted">{files(usage.entries)}</p>
                  </div>
                  <Button variant="text" size="small" disabled={busy !== null || usage.entries === 0} onClick={() => void clear(category)}>
                    {t(locale, busy === category ? "settings.data.clearing" : "settings.data.clear")}
                  </Button>
                </li>
              );
            })}
          </ul>

          <Button variant="outlined" color="error" fullWidth className="mt-6" disabled={busy !== null || overview.total.entries === 0} onClick={() => void clear("all")}>
            {t(locale, busy === "all" ? "settings.data.clearing" : "settings.data.clearAll")}
          </Button>
        </>
      )}
      </Section>
    </div>
  );
}

// The list exposes each value to assistive technology, so the chart is decorative.
function CacheBreakdown({ locale, overview, active, onActive }: {
  locale: AppLocale;
  overview: CacheOverview;
  active: CacheCategory | null;
  onActive: (category: CacheCategory | null) => void;
}) {
  const total = overview.total.bytes;
  const parts = CACHE_CATEGORIES.filter((category) => overview.categories[category].bytes > 0);
  if (total === 0 || parts.length === 0) return <div aria-hidden="true" className="mt-3 h-2.5 rounded-full bg-track" />;
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return (
    <div aria-hidden="true" className="mt-3 flex h-2.5 gap-[2px] overflow-hidden rounded-full" onMouseLeave={() => onActive(null)}>
      {parts.map((category) => {
        const bytes = overview.categories[category].bytes;
        return (
          <span
            key={category}
            title={`${t(locale, `settings.data.categories.${category}`)} · ${formatBytes(bytes)} · ${percent.format(bytes / total)}`}
            onMouseEnter={() => onActive(category)}
            className="h-full min-w-[3px] transition-opacity"
            style={{ flex: `${bytes} 1 0px`, background: `var(--mn-cache-${category})`, opacity: active && active !== category ? 0.35 : 1 }}
          />
        );
      })}
    </div>
  );
}

/** Always show songs under their Japanese titles (shared with the music pages' preference). */
function JapaneseTitlesToggle({ locale }: { locale: AppLocale }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(getForceJapaneseTitles());
    const sync = () => setOn(getForceJapaneseTitles());
    window.addEventListener(SONG_TITLE_PREFERENCE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SONG_TITLE_PREFERENCE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return (
    <label className="flex cursor-pointer items-center gap-4">
      <span className="min-w-0 flex-1">
        <span className="block text-base text-ink">{t(locale, "settings.songTitles.forceJapanese")}</span>
        <span className="mt-1 block text-sm text-muted">{t(locale, "settings.songTitles.hint")}</span>
      </span>
      <Switch
        checked={on}
        className="-mr-3 shrink-0"
        onChange={(event) => {
          setOn(event.target.checked);
          setForceJapaneseTitles(event.target.checked);
        }}
      />
    </label>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex min-h-6 items-center gap-3">
        <h3 className="min-w-0 flex-1 text-label text-primary">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function SelectChevron({ className }: { className?: string }) {
  return <Icon name="chevronDown" className={`${className ?? ""} h-5 w-5 text-muted`} />;
}

function Segmented<T extends string>({ label, value, options, optionLabel, optionIcon, onChange }: {
  label: string;
  value: T;
  options: readonly T[];
  optionLabel: (value: T) => string;
  optionIcon?: (value: T) => IconName;
  onChange: (value: T) => void;
}) {
  return (
    <ToggleButtonGroup exclusive fullWidth value={value} onChange={(_, next: T | null) => next && onChange(next)} aria-label={label}>
      {options.map((option) => (
        <ToggleButton key={option} value={option} className="min-w-0 gap-1 whitespace-nowrap !px-1 sm:!px-2">
          {optionIcon && <Icon name={optionIcon(option)} className="size-[18px] shrink-0" />}
          {optionLabel(option)}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

export default SettingsDrawer;
