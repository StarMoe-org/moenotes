"use client";

import { SiriusIcon } from "@/components/shared/SiriusLoader";
import { useEffect, useMemo, useState, useRef } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import AssetGallery, { type GalleryAsset } from "@/components/shared/AssetGallery";
import DetailHero from "@/components/shared/DetailHero";
import { DetailList, DetailRow } from "@/components/shared/DetailRows";
import { BandLogoMark } from "@/components/shared/BandLogo";
import { moveReleaseUrls } from "@/lib/assets/release";
import { entityServer, forServer, valueForServer, type ServerFaceted, type ServerFacetedValue } from "@/lib/servers/facets";
import { useAssetUrl, useContentServer } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { formatMasterDay } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { localizePath } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";
import { getChartPreviewHref } from "@/lib/music/chart-preview";
import { getLivePlayHref } from "@/lib/music/live-player";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";
import SpoilerNotice from "@/components/shared/SpoilerNotice";
import ChartSheetDialog from "@/components/music/ChartSheetDialog";
import { difficultyStyles } from "@/components/music/difficulty-styles";
import {
  type MusicViewModel,
  type SongDifficultyModel,
} from "@/lib/music/data";
import type { MusicDetailData } from "@/lib/masterdata/build-data";
import type { MusicLiveDropRewards, MusicLiveExtras } from "@/lib/masterdata/build-music";
import { useSongTitle } from "@/lib/music/title-preference";
import { useChartMetrics } from "@/lib/music/use-chart-metrics";
import MusicChartPanel, { MusicExpRewards } from "@/components/music/MusicChartPanel";
import MusicDropRewards from "@/components/music/MusicDropRewards";
import { rewardName } from "@/components/shared/RewardChip";
import {
  getCardTypeIconUrl,
  getBandSmallIconUrl,
  getCharacterFaceIconUrl,
  type CardType,
} from "@/lib/cards/assets";

interface Props {
  locale: AppLocale;
  songId: number;
  initialSong: ServerFaceted<MusicViewModel> | null;
  liveDetail?: MusicDetailData | null;
  liveExtras?: ServerFacetedValue<MusicLiveExtras> | null;
  /** Mode-specific score-rank drop tables, per server. */
  liveDropRewards?: ServerFacetedValue<MusicLiveDropRewards> | null;
  servers: GameServer[];
}

export default function MusicDetail({ locale, initialSong, liveDetail, liveExtras, liveDropRewards, servers }: Props) {
  const server = useContentServer(locale, servers);
  const song = useMemo(() => initialSong && moveReleaseUrls(forServer(initialSong, server), entityServer(initialSong, server)), [initialSong, server]);
  const extras = useMemo(() => (liveExtras ? valueForServer(liveExtras, server) : null), [liveExtras, server]);
  const dropRewards = useMemo(() => (liveDropRewards ? valueForServer(liveDropRewards, server) : null), [liveDropRewards, server]);
  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={initialSong?.servers ?? []}>
      <MusicDetailView locale={locale} song={song} liveDetail={liveDetail ?? null} extras={extras} dropRewards={dropRewards} />
    </ServerScope>
  );
}

function MusicDetailView({ locale, song, liveDetail, extras, dropRewards }: { locale: AppLocale; song: MusicViewModel | null; liveDetail: MusicDetailData | null; extras: MusicLiveExtras | null; dropRewards: MusicLiveDropRewards | null }) {
  const assetUrl = useAssetUrl();
  const titleOf = useSongTitle();
  const { index: metrics, status: metricsStatus } = useChartMetrics();
  const timeZone = useDisplayTimeZone();
  const [sheetDifficulty, setSheetDifficulty] = useState<SongDifficultyModel["difficulty"] | null>(null);

  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const isUnreleased = Boolean(song?.startAt && isSpoiler(song.startAt, now));

  if (!song) {
    return (
      <div className="py-6 text-center">
        <h1 className="text-subtitle text-ink">{t(locale, "music.detailNotFound")}</h1>
        <p className="mx-auto mt-1 max-w-xl text-sm text-muted">{t(locale, "music.detailNotFoundDescription")}</p>
      </div>
    );
  }

  if (isUnreleased && !showSpoiler) {
    return <SpoilerNotice locale={locale} />;
  }

  const attributeName = t(locale, `cards.attributes.${song.musicType}`);
  const title = titleOf(song);
  const jacket: GalleryAsset[] = [{ id: "jacket", label: t(locale, "music.assets.jacket"), url: song.jacketUrl, downloadName: `${song.jacketAssetName}.webp` }];

  return (
    <div className="min-w-0 space-y-3">
      <DetailHero
        title={title}
        subtitle={title !== song.title ? song.title : undefined}
        eyebrow={<>
          <BandLogoMark locale={locale} bandId={song.bandId} />
          <span>{song.bandName}</span>
          <span className="inline-flex items-center gap-1.5 text-ink"><img className="h-5 w-5" src={assetUrl(getCardTypeIconUrl(song.musicType as CardType))} alt="" aria-hidden="true" />{attributeName}</span>
        </>}
      >
        {song.vocalists.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-2" aria-label={t(locale, "music.vocals")}>
            {song.vocalists.map((vocalist) => (
              <li key={vocalist.id}>
                <a href={localizePath(`/characters/${vocalist.id}`, locale)} className="interactive inline-flex items-center gap-1.5 px-1 py-1 text-sm text-primary hover:underline">
                  <img className="h-7 w-7 rounded-full bg-track object-cover" src={assetUrl(getCharacterFaceIconUrl(vocalist.id))} alt="" aria-hidden="true" />
                  {vocalist.name}
                </a>
              </li>
            ))}
          </ul>
        )}
      </DetailHero>

      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)] lg:items-start">
        <aside className="min-w-0 lg:sticky lg:top-24">
          <AssetGallery locale={locale} assets={jacket} shape="square">
            <SongAudioPanel locale={locale} song={song} title={title} />
          </AssetGallery>
        </aside>

        <section className="min-w-0 space-y-3">
          <DetailList>
            <DetailRow label={t(locale, "music.composer")} value={song.composer} />
            <DetailRow label={t(locale, "music.lyricist")} value={song.lyricist} />
            <DetailRow label={t(locale, "music.arranger")} value={song.arranger} />
            <DetailRow label={t(locale, "cards.detailBand")} value={
              <span className="inline-flex items-center gap-1.5">
                <img className="h-5 w-auto object-contain" src={assetUrl(getBandSmallIconUrl(song.bandId))} alt="" aria-hidden="true" />
                {song.bandName}
              </span>
            } />
            <DetailRow label={t(locale, "music.releaseDate")} value={formatMasterDay(song.startAt, locale, timeZone)} />
            <DetailRow label={t(locale, "music.songId")} value={`#${song.id}`} />
            <DetailRow label={t(locale, "music.jacketAsset")} value={song.jacketAssetName} />
          </DetailList>

          <div className="paper overflow-hidden">
            <div className="border-b border-divider px-3 py-2">
              <h2 className="text-subtitle">
                {t(locale, "music.difficultiesTitle")}
              </h2>
            </div>
            <div className="divide-y divide-divider">
              {song.difficulties.map((diff) => {
                const config = difficultyStyles[diff.difficulty];
                const level = t(locale, `music.difficultyLevels.${diff.difficulty}`);
                const previewButton = "button button-flat button-small";

                return (
                  <div key={diff.difficulty} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 tabular-nums">
                    <span className={`w-7 text-label ${config.labelColor}`} title={level}>{config.shortLabel}</span>
                    <span className="w-10 text-right text-label">{diff.displayLevel}</span>
                    <span className="text-caption text-muted">{t(locale, "music.notesCount", { count: diff.notesCount })}</span>
                    <div className="ml-auto flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => setSheetDifficulty(diff.difficulty)}
                        aria-label={t(locale, "music.preview2dLabel", { difficulty: level })}
                        className={previewButton}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <rect x="4" y="3" width="16" height="18" rx="2" /><path d="M10 3v18M4 12h16" />
                        </svg>
                        {t(locale, "music.preview2d")}
                      </button>
                      <a
                        href={getChartPreviewHref(locale, { musicId: song.id, difficulty: diff.difficulty })}
                        aria-label={t(locale, "music.preview3dLabel", { difficulty: level })}
                        className={previewButton}
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg>
                        {t(locale, "music.preview3d")}
                      </a>
                      <a
                        href={getLivePlayHref(locale, { musicId: song.id, difficulty: diff.difficulty })}
                        aria-label={t(locale, "music.playLabel", { difficulty: level })}
                        className={previewButton}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4h6l5 16H4z" /><path d="M6 15h12" /></svg>
                        {t(locale, "music.play")}
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <MusicChartPanel
            locale={locale}
            song={song}
            metrics={metrics}
            status={metricsStatus}
            comboTiers={extras?.comboTiers ?? []}
            perfectTimings={extras?.perfectTimings ?? []}
            justJudgementTypes={extras?.justJudgementTypes ?? []}
          />

          {liveDetail && <LiveSystemSections locale={locale} detail={liveDetail} />}

          {extras && <MusicExpRewards locale={locale} rewards={extras.expRewards} />}

          {dropRewards && <MusicDropRewards locale={locale} rewards={dropRewards} />}

          <div className="flex justify-start">
            <a href={localizePath(getRoutePathById("music"), locale)} className="button button-flat">
              {t(locale, "music.backToList")}
            </a>
          </div>
        </section>
      </div>

      {song.difficulties.length > 0 && (
        <ChartSheetDialog locale={locale} song={song} difficulty={sheetDifficulty} onClose={() => setSheetDifficulty(null)} />
      )}
    </div>
  );
}

function LiveSystemSections({ locale, detail }: { locale: AppLocale; detail: MusicDetailData }) {
  const { live, comboRewards, scoreRewards } = detail;
  if (!live) return null;
  const hasScoreRanks = live.scoreRanks.length > 0;
  const hasCombo = comboRewards.length > 0;
  const hasScore = scoreRewards.length > 0;
  if (!hasScoreRanks && !hasCombo && !hasScore && live.categories.length === 0 && live.anotherVocals.length === 0) return null;

  return (
    <div className="paper overflow-hidden">
      <div className="border-b border-divider px-3 py-2">
        <h2 className="text-subtitle">{t(locale, "music.live.title")}</h2>
      </div>
      <div className="space-y-3 p-3">
        {live.categories.length > 0 && (
          <section>
            <h3 className="text-caption text-muted">{t(locale, "music.live.categories")}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              {live.categories.map((category) => (
                <span key={category.id} className="text-sm text-ink">
                  {category.name}
                </span>
              ))}
            </div>
          </section>
        )}

        {live.anotherVocals.length > 0 && (
          <section>
            <h3 className="text-caption text-muted">{t(locale, "music.live.anotherVocals")}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              {live.anotherVocals.map((vocal) => (
                <a
                  key={vocal.characterId}
                  href={localizePath(`/characters/${vocal.characterId}`, locale)}
                  className="interactive inline-flex min-h-8 items-center px-1 text-sm text-primary hover:underline"
                >
                  {vocal.name}
                </a>
              ))}
            </div>
          </section>
        )}

        {hasScoreRanks && (
          <section>
            <h3 className="text-caption text-muted">{t(locale, "music.live.scoreRanks")}</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="min-w-full divide-y divide-divider text-sm">
                <thead className="bg-subtle text-left text-caption text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2">{t(locale, "music.live.rank")}</th>
                    <th scope="col" className="px-3 py-2 text-right">{t(locale, "music.live.requiredScore")}</th>
                    <th scope="col" className="px-3 py-2 text-right">{t(locale, "music.live.battleScore")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider tabular-nums">
                  {live.scoreRanks.filter((row) => row.requiredScore > 0).map((row) => (
                    <tr key={row.liveScoreRank}>
                      <th scope="row" className="px-3 py-2 text-left font-medium text-primary">{row.rank}</th>
                      <td className="px-3 py-2 text-right font-mono font-medium text-ink">{row.requiredScore.toLocaleString(locale)}</td>
                      <td className="px-3 py-2 text-right font-mono text-muted">{row.battleLiveRequiredScore > 0 ? row.battleLiveRequiredScore.toLocaleString(locale) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {(hasCombo || hasScore) && (
          <section className="grid gap-3 xl:grid-cols-2">
            {hasScore && (
              <div>
                <h3 className="text-caption text-muted">{t(locale, "music.live.scoreRewards")}</h3>
                <ul className="mt-1 divide-y divide-divider">
                  {scoreRewards.map((entry, index) => (
                    <li key={`${entry.liveScoreRank}-${index}`} className="flex items-center justify-between gap-2 py-2">
                      <span className="font-medium text-primary">{entry.rank}</span>
                      <span className="min-w-0 flex-1 text-right text-caption [overflow-wrap:anywhere]">{rewardName(entry.reward, locale)}<span className="ml-1.5 font-mono text-caption text-muted">×{entry.reward.count.toLocaleString(locale)}</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {hasCombo && (
              <div>
                <h3 className="text-caption text-muted">{t(locale, "music.live.comboRewards")}</h3>
                <ul className="mt-1 divide-y divide-divider">
                  {comboRewards.map((entry, index) => (
                    <li key={`${entry.difficulty}-${index}`} className="flex items-center justify-between gap-2 py-2">
                      <span className="text-caption text-primary">{t(locale, `music.difficultyLevels.${entry.difficulty}`)}</span>
                      <span className="min-w-0 flex-1 text-right text-caption [overflow-wrap:anywhere]">{rewardName(entry.reward, locale)}<span className="ml-1.5 font-mono text-caption text-muted">×{entry.reward.count.toLocaleString(locale)}</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

async function saveRemoteFile(url: string, filename: string): Promise<void> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    // Some browsers fail to read large responses as blobs.
    const objectUrl = window.URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: response.headers.get("content-type") ?? "" }));
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(objectUrl);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

function safeFilename(value: string): string {
  return value.replace(/[\/:*?"<>|]+/g, "_").trim() || "audio";
}

function SongAudioPanel({ locale, song, title }: { locale: AppLocale; song: MusicViewModel; title: string }) {
  const tracks = [
    song.audioUrl && { kind: "full" as const, url: song.audioUrl },
    song.previewAudioUrl && { kind: "preview" as const, url: song.previewAudioUrl },
  ].filter((track): track is { kind: "full" | "preview"; url: string } => Boolean(track));
  const [active, setActive] = useState(0);
  const [downloading, setDownloading] = useState<string | null>(null);

  if (tracks.length === 0) {
    return (
      <div className="text-sm">
        <p className="font-medium text-ink">{t(locale, "music.audio.unavailableTitle")}</p>
        <p className="mt-1.5 text-caption leading-6 text-muted">{t(locale, "music.audio.unavailableDescription")}</p>
      </div>
    );
  }

  const track = tracks[Math.min(active, tracks.length - 1)]!;
  const download = async (item: (typeof tracks)[number]) => {
    setDownloading(item.kind);
    const suffix = item.kind === "preview" ? "_short" : "";
    await saveRemoteFile(item.url, `${safeFilename(title)}${suffix}.m4a`);
    setDownloading(null);
  };

  return (
    <div className="space-y-3">
      {tracks.length > 1 && (
        <div className="toggle-group w-fit max-w-full" role="group" aria-label={t(locale, "music.audio.title")}>
          {tracks.map((item, index) => (
            <button
              key={item.kind}
              type="button"
              onClick={() => setActive(index)}
              aria-pressed={index === active}
              className="toggle-button"
            >
              {t(locale, `music.audio.${item.kind}`)}
            </button>
          ))}
        </div>
      )}
      <AudioPlayer locale={locale} src={track.url} title={title} label={t(locale, `music.audio.${track.kind}`)} />
      <div className="flex flex-wrap gap-2">
        {tracks.map((item) => (
          <button
            key={item.kind}
            type="button"
            onClick={() => download(item)}
            disabled={downloading !== null}
            className="button button-flat button-small"
          >
            {downloading === item.kind
              ? <SiriusIcon className="" />
              : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M5 20h14" /></svg>}
            {t(locale, "music.audio.download", { kind: t(locale, `music.audio.${item.kind}`) })}
          </button>
        ))}
      </div>
    </div>
  );
}

function AudioPlayer({ locale, src, title, label }: { locale: AppLocale; src: string; title: string; label: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.load();
    }
  }, [src]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play().catch((err) => console.error("Audio playback error:", err));
    }
  };

  const onTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const onLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration || 0);
    }
  };

  const onAudioEnded = () => {
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const formatTime = (time: number) => {
    if (isNaN(time)) return "0:00";
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <audio
        ref={audioRef}
        src={src}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={onTimeUpdate}
        onLoadedMetadata={onLoadedMetadata}
        onEnded={onAudioEnded}
      />

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="text-caption text-primary block">
            {label}
          </span>
          <span className="text-caption text-ink truncate block mt-0.5" title={title}>
            {title}
          </span>
        </div>

        <button
          type="button"
          onClick={togglePlay}
          className="icon-button button-primary shrink-0"
          aria-label={t(locale, isPlaying ? "music.audio.pause" : "music.audio.play")}
        >
          {isPlaying ? (
            <svg className="fill-current" viewBox="0 0 24 24">
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
            </svg>
          ) : (
            <svg className="fill-current ml-0.5" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span className="font-mono text-caption text-muted shrink-0 w-8">
          {formatTime(currentTime)}
        </span>
        <input
          type="range"
          aria-label={t(locale, "music.audio.seek")}
          min={0}
          max={duration || 100}
          value={currentTime}
          onChange={handleSeek}
          className="range min-w-0 flex-1"
          style={{ "--range-progress": `${duration ? (currentTime / duration) * 100 : 0}%` } as React.CSSProperties}
        />
        <span className="font-mono text-caption text-muted shrink-0 w-8 text-right">
          {formatTime(duration)}
        </span>
      </div>
    </div>
  );
}
