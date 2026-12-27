"use client";

import SiriusLoader, { SiriusIcon } from "@/components/shared/SiriusLoader";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { StoryPlayer } from "ournotes-player/story";
import { assetConfig } from "@/config/assets";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import Modal from "@/components/shared/Modal";
import Popover from "@/components/shared/Popover";
import { fetchStorySite, type StoryRuntimes } from "@/lib/story/player-client";
import {
  buildStoryPlayerEntries,
  isStoryPlayerEntryReleased,
  isStoryPlayerRequestReleased,
  formatMegabytes,
  getStoryManifestUrl,
  getStoryPlayerHref,
  getStoryPlayerArtworkUrl,
  parseStoryPlayerSearch,
  STORY_LANGUAGES,
  storyDownloadBytes,
  storyLanguageFor,
  type StoryLanguage,
  type StoryPickerStory,
  type StoryPlayerEntry,
  type StorySiteEntry,
} from "@/lib/story/player-data";
import StoryStage from "@/components/tools/StoryStage";
import StoryPickerDialog from "@/components/tools/StoryPickerDialog";
import SpoilerNotice from "@/components/shared/SpoilerNotice";
import { useSpoilerSetting } from "@/lib/settings/spoiler";
import {
  AutoIcon,
  ChevronIcon,
  FastForwardIcon,
  FullscreenIcon,
  InfoIcon,
  LanguageIcon,
  NextLineIcon,
  PlayIcon,
  SettingsIcon,
  SkipIcon,
  StoryListIcon,
} from "@/components/tools/story-icons";

interface Props {
  locale: AppLocale;
  stories: StoryPickerStory[];
}

type SiteState = { kind: "loading" } | { kind: "error"; detail: string } | { kind: "ready"; entries: StorySiteEntry[] };

export default function StoryPlayerTool({ locale, stories }: Props) {
  const [site, setSite] = useState<SiteState>({ kind: "loading" });
  const [siteAttempt, setSiteAttempt] = useState(0);
  const [advId, setAdvId] = useState<number | null>(null);
  const [restored, setRestored] = useState(false);
  const [language, setLanguage] = useState<StoryLanguage | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [runtimes, setRuntimes] = useState<StoryRuntimes | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setSite({ kind: "loading" });
    fetchStorySite(controller.signal, { stories }).then(
      (entries) => {
        if (active && !controller.signal.aborted) setSite({ kind: "ready", entries });
      },
      (error: unknown) => {
        if (active && !controller.signal.aborted) setSite({ kind: "error", detail: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [siteAttempt, stories]);

  const entries = useMemo<StoryPlayerEntry[]>(() => {
    if (site.kind !== "ready") return [];
    return buildStoryPlayerEntries(stories, site.entries);
  }, [site, stories]);

  const { now } = useSpoilerSetting();
  const visibleEntries = useMemo(
    () => entries.filter((entry) => isStoryPlayerEntryReleased(entry, now)),
    [entries, now],
  );
  const index = useMemo(() => visibleEntries.findIndex((entry) => entry.advId === advId), [visibleEntries, advId]);
  const blockedRequest = site.kind === "ready" && advId !== null
    && !isStoryPlayerRequestReleased(advId, entries, now);
  const current = !blockedRequest && index >= 0 ? visibleEntries[index]! : null;

  // Accept the address only as an id. Unknown/unreleased ids are never fetched from a cloud manifest directly.
  useEffect(() => {
    if (site.kind !== "ready" || restored) return;
    const requested = parseStoryPlayerSearch(window.location.search);
    if (requested !== null) setAdvId(requested);
    setRestored(true);
  }, [site, restored]);

  const dialogOpen = pickerOpen || infoOpen;
  useEffect(() => {
    if (!restored || dialogOpen) return;
    const baseHref = getStoryPlayerHref(locale, advId ?? undefined);
    replaceUrl(baseHref);
  }, [restored, dialogOpen, advId, locale]);

  const choose = useCallback((id: number) => {
    setAdvId(id);
    window.scrollTo({ top: 0 });
  }, []);
  const openPicker = useCallback(() => setPickerOpen(true), []);
  const openInfo = useCallback(() => setInfoOpen(true), []);

  return (
    <div className="space-y-2 @container">
      {blockedRequest ? (
        <SpoilerNotice locale={locale} />
      ) : current ? (
        <StoryView
          key={current.advId}
          locale={locale}
          entry={current}
          language={language}
          onLanguage={setLanguage}
          previous={index > 0 ? visibleEntries[index - 1]! : null}
          next={index + 1 < visibleEntries.length ? visibleEntries[index + 1]! : null}
          onChoose={choose}
          onPick={openPicker}
          onInfo={openInfo}
          onRuntimes={setRuntimes}
        />
      ) : (
        <StageEmpty locale={locale} site={site} onChoose={openPicker} onInfo={openInfo} onRetry={() => setSiteAttempt((value) => value + 1)} />
      )}
      <p className="px-1 text-right text-caption text-muted">{t(locale, "storyPlayer.credit")}</p>

      <StoryPickerDialog locale={locale} entries={visibleEntries} open={pickerOpen} onClose={() => setPickerOpen(false)} currentId={advId} onSelect={choose} />
      <StoryInfoDialog locale={locale} open={infoOpen} onClose={() => setInfoOpen(false)} runtimes={runtimes} />
    </div>
  );
}

function StoryView({ locale, entry, language, onLanguage, previous, next, onChoose, onPick, onInfo, onRuntimes }: {
  locale: AppLocale;
  entry: StoryPlayerEntry;
  language: StoryLanguage | null;
  onLanguage: (language: StoryLanguage) => void;
  previous: StoryPlayerEntry | null;
  next: StoryPlayerEntry | null;
  onChoose: (advId: number) => void;
  onPick: () => void;
  onInfo: () => void;
  onRuntimes: (runtimes: StoryRuntimes) => void;
}) {
  const [player, setPlayer] = useState<StoryPlayer | null>(null);
  const [startLanguage, setStartLanguage] = useState(() => storyLanguageFor(locale, entry.site, language));
  const [shown, setShown] = useState<StoryLanguage>(startLanguage);
  const [switching, setSwitching] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => () => {
    aliveRef.current = false;
  }, []);
  const languages = useMemo(() => STORY_LANGUAGES.filter((code) => entry.site.languages.includes(code)), [entry.site.languages]);

  const pickLanguage = (code: StoryLanguage) => {
    if (code === shown || switching) return;
    const previous = shown;
    onLanguage(code);
    setShown(code);
    if (!player || player.disposed) {
      setStartLanguage(code);
      return;
    }
    setSwitching(true);
    player.setLanguage(code).catch(() => {
      // Roll back header state when the player could not switch (e.g. aborted or failed language store load).
      if (aliveRef.current) {
        setShown(previous);
        onLanguage(previous);
      }
    }).finally(() => {
      if (aliveRef.current) setSwitching(false);
    });
  };

  return (
    <>
      <StoryHeader
        locale={locale}
        entry={entry}
        languages={languages}
        language={shown}
        switching={switching}
        onLanguage={pickLanguage}
        previous={previous}
        next={next}
        onChoose={onChoose}
        onPick={onPick}
        onInfo={onInfo}
      />
      <StoryStage
        key={startLanguage}
        locale={locale}
        manifest={getStoryManifestUrl(entry.site.root, entry.site.manifest)}
        region={entry.site.server}
        advId={entry.advId}
        language={startLanguage}
        title={entry.title}
        simple={entry.site.playbackMode === 1}
        nextEpisode={next ? next.title || `ADV ${next.advId}` : null}
        onNextEpisode={() => next && onChoose(next.advId)}
        onReady={(created, loaded) => {
          setPlayer(created);
          onRuntimes(loaded);
        }}
      />
    </>
  );
}

function StoryHeader({ locale, entry, languages, language, switching, onLanguage, previous, next, onChoose, onPick, onInfo }: {
  locale: AppLocale;
  entry: StoryPlayerEntry;
  languages: StoryLanguage[];
  language: StoryLanguage;
  switching: boolean;
  onLanguage: (language: StoryLanguage) => void;
  previous: StoryPlayerEntry | null;
  next: StoryPlayerEntry | null;
  onChoose: (advId: number) => void;
  onPick: () => void;
  onInfo: () => void;
}) {
  const episode = [entry.episodeLabel, entry.episodeNote].filter(Boolean).join(" ");
  const eyebrow = [entry.groupTitle, episode].filter(Boolean).join(" · ");
  const bytes = storyDownloadBytes(entry.site, language);
  const title = entry.title || `ADV ${entry.advId}`;
  const summary = (
    <>
      <EpisodeArtwork locale={locale} entry={entry} />
      <span className="min-w-0">
        {eyebrow && <span className="block truncate text-caption text-primary">{eyebrow}</span>}
        <span className="mt-0.5 line-clamp-2 text-subtitle text-ink group-hover:text-primary">{title}</span>
        <span className="mt-0.5 block font-mono text-caption text-muted">ADV {entry.advId}{bytes > 0 ? ` · ${formatMegabytes(bytes)}` : ""}</span>
      </span>
    </>
  );

  return (
    <div className="paper flex flex-wrap items-center gap-2 p-2 sm:px-4">
      {entry.category === "other" ? (
        <div className="flex min-w-0 flex-1 basis-48 items-center gap-2">{summary}</div>
      ) : (
        <a href={localizePath(`/story/${entry.advId}`, locale)} title={t(locale, "storyPlayer.readText")} className="group flex min-w-0 flex-1 basis-48 items-center gap-2 rounded-[2px]">
          {summary}
        </a>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex gap-1">
          <IconButton label={previous ? `${t(locale, "storyPlayer.previous")}: ${previous.title}` : t(locale, "storyPlayer.previous")} disabled={!previous} onClick={() => previous && onChoose(previous.advId)}>
            <ChevronIcon direction="left" />
          </IconButton>
          <IconButton label={next ? `${t(locale, "storyPlayer.next")}: ${next.title}` : t(locale, "storyPlayer.next")} disabled={!next} onClick={() => next && onChoose(next.advId)}>
            <ChevronIcon direction="right" />
          </IconButton>
        </div>
        {languages.length > 0 && <LanguageSelect locale={locale} languages={languages} value={language} busy={switching} onChange={onLanguage} />}
        <IconButton label={t(locale, "storyPlayer.info.title")} onClick={onInfo}>
          <InfoIcon />
        </IconButton>
        <button
          type="button"
          onClick={onPick}
          className="button button-primary"
        >
          <StoryListIcon />
          {t(locale, "storyPlayer.chooseStory")}
        </button>
      </div>
    </div>
  );
}

function EpisodeArtwork({ locale, entry }: { locale: AppLocale; entry: StoryPlayerEntry }) {
  const [failed, setFailed] = useState(false);
  const url = getStoryPlayerArtworkUrl(entry.image, locale, entry.assetServer);
  const box = "h-12 w-20 shrink-0 rounded-[2px] sm:h-14 sm:w-24";
  if (!url || failed) {
    return (
      <span className={`${box} grid place-items-center bg-subtle text-primary`} aria-hidden="true">
        <StoryListIcon className="h-6 w-6 opacity-70" />
      </span>
    );
  }
  return <img src={url} alt="" onError={() => setFailed(true)} className={`${box} bg-track object-cover`} />;
}

function LanguageSelect({ locale, languages, value, busy, onChange }: {
  locale: AppLocale;
  languages: StoryLanguage[];
  value: StoryLanguage;
  busy: boolean;
  onChange: (language: StoryLanguage) => void;
}) {
  const label = t(locale, `storyPlayer.languages.${value}`);
  const name = `${t(locale, "storyPlayer.language")}: ${label}`;
  return (
    <Popover
      align="end"
      minWidth={150}
      trigger={({ ref, onClick, ...aria }) => (
        <button
          ref={ref as Ref<HTMLButtonElement>}
          type="button"
          onClick={onClick}
          {...aria}
          disabled={busy || languages.length < 2}
          aria-busy={busy}
          aria-label={name}
          title={name}
          className="button button-outline"
        >
          <LanguageIcon className="text-primary" />
          <span>{label}</span>
          {busy
            ? <SiriusIcon />
            : languages.length > 1 && <ChevronIcon direction="down" className="opacity-60" />}
        </button>
      )}
    >
      {({ close }) => languages.map((code) => (
        <button
          key={code}
          type="button"
          role="menuitemradio"
          aria-checked={code === value}
          onClick={() => {
            onChange(code);
            close();
          }}
          className="menu-item"
        >
          {t(locale, `storyPlayer.languages.${code}`)}
        </button>
      ))}
    </Popover>
  );
}

function StoryInfoDialog({ locale, open, onClose, runtimes }: { locale: AppLocale; open: boolean; onClose: () => void; runtimes: StoryRuntimes | null }) {
  const motionSync = runtimes ? runtimes.motionSync : Boolean(assetConfig.motionSyncCore);
  const legend: Array<{ icon: ReactNode; key: string }> = [
    { icon: <PlayIcon className="h-4 w-4" />, key: "play" },
    { icon: <NextLineIcon className="h-4 w-4" />, key: "next" },
    { icon: <AutoIcon className="h-4 w-4" />, key: "auto" },
    { icon: <FastForwardIcon className="h-4 w-4" />, key: "fastForward" },
    { icon: <SkipIcon className="h-4 w-4" />, key: "skip" },
    { icon: <SettingsIcon className="h-4 w-4" />, key: "settings" },
    { icon: <FullscreenIcon className="h-4 w-4" />, key: "fullscreen" },
  ];
  const keys: Array<{ keys: string[]; key: string }> = [
    { keys: ["Space", "Enter"], key: "next" },
    { keys: ["A"], key: "auto" },
    { keys: ["F"], key: "fastForward" },
    { keys: ["K"], key: "play" },
  ];

  return (
    <Modal isOpen={open} onClose={onClose} title={t(locale, "storyPlayer.info.title")} closeLabel={t(locale, "actions.close")} size="md">
      <div className="space-y-2 text-sm leading-6 text-muted">
        <section className="space-y-2">
          <h3 className="text-caption text-ink">{t(locale, "storyPlayer.info.controls")}</h3>
          <ul className="grid gap-x-4 sm:grid-cols-2">
            {legend.map((item) => (
              <li key={item.key} className="flex items-start gap-2 border-b border-divider py-2">
                <span className="grid size-6 shrink-0 place-items-center text-primary">{item.icon}</span>
                <span className="min-w-0">
                  <span className="block text-caption text-ink">{t(locale, `storyPlayer.info.legend.${item.key}.name`)}</span>
                  <span className="block text-caption leading-4">{t(locale, `storyPlayer.info.legend.${item.key}.description`)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="text-caption text-ink">{t(locale, "storyPlayer.info.shortcuts")}</h3>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
            {keys.map((item) => (
              <li key={item.key} className="flex items-center gap-1.5 text-caption">
                {item.keys.map((key, position) => (
                  <span key={key} className="flex items-center gap-1.5">
                    {position > 0 && <span aria-hidden="true">/</span>}
                    <kbd className="rounded-[2px] border border-divider bg-paper px-1.5 py-px font-mono text-caption text-ink">{key}</kbd>
                  </span>
                ))}
                <span>{t(locale, `storyPlayer.info.legend.${item.key}.name`)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="text-caption text-ink">{t(locale, "storyPlayer.info.about")}</h3>
          <p>{t(locale, "storyPlayer.notice")}</p>
          {motionSync ? (
            <Note>
              {t(locale, "storyPlayer.motionSyncLicense")}{" "}
              <a href={assetConfig.motionSyncLicense} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-2">
                {t(locale, "storyPlayer.motionSyncLicenseLink")}
              </a>
            </Note>
          ) : (
            <Note>{t(locale, "storyPlayer.noMotionSync")}</Note>
          )}
        </section>
      </div>
    </Modal>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 border-t border-divider pt-2 text-caption leading-5 text-muted">
      <InfoIcon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <span>{children}</span>
    </p>
  );
}

function StageEmpty({ locale, site, onChoose, onInfo, onRetry }: { locale: AppLocale; site: SiteState; onChoose: () => void; onInfo: () => void; onRetry: () => void }) {
  const empty = site.kind === "ready" && site.entries.length === 0;
  return (
    <div className="paper grid min-h-40 place-items-center p-4">
      <div className="relative">
        {site.kind === "loading" && <SiriusLoader locale={locale} compact label={t(locale, "storyPlayer.listLoading")} />}
        {site.kind === "error" && (
          <>
            <p className="text-label text-error">{t(locale, "storyPlayer.listError")}</p>
            <button type="button" onClick={onRetry} className="button button-outline mt-2">{t(locale, "storyPlayer.retry")}</button>
          </>
        )}
        {empty && <p className="text-label text-muted">{t(locale, "storyPlayer.listEmpty")}</p>}
        {site.kind === "ready" && !empty && (
          <>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={onChoose}
                className="button button-primary"
              >
                <StoryListIcon />
                {t(locale, "storyPlayer.chooseStory")}
              </button>
              <button type="button" onClick={onInfo} className="button button-outline">
                <InfoIcon />
                {t(locale, "storyPlayer.info.title")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function IconButton({ label, disabled = false, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="icon-button button-outline">
      {children}
    </button>
  );
}

function replaceUrl(href: string) {
  const apply = () => {
    if (`${window.location.pathname}${window.location.search}` !== href) window.history.replaceState(window.history.state, "", href);
  };
  if (window.history.state?.modal) window.addEventListener("popstate", apply, { once: true });
  else apply();
}
