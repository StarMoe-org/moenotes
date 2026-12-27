"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import AudioPlayButton from "@/components/shared/AudioPlayButton";
import ListCardBadge from "@/components/shared/ListCardBadge";
import { getBandSmallIconUrl, getCardTypeIconUrl, type CardType } from "@/lib/cards/assets";
import type { MusicViewModel } from "@/lib/music/data";
import { useSongTitle } from "@/lib/music/title-preference";
import { songTrack } from "@/lib/music/tracks";
import { getRoutePathById } from "@/lib/route/registry";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import SongLevels from "./SongLevels";

interface Props {
  song: MusicViewModel;
  locale: AppLocale;
  onClick?: () => void;
  badge?: string | undefined;
  playable?: boolean;
}

export default function SongCard({ song, locale, onClick, badge, playable = false }: Props) {
  const assetUrl = useAssetUrl();
  const titleOf = useSongTitle();
  const title = titleOf(song);
  const track = playable ? songTrack(song, title, assetUrl) : null;

  return (
    <div className="list-card relative min-w-0 overflow-hidden focus-within:outline-2 focus-within:outline-primary">
      <a
        href={localizePath(`${getRoutePathById("music")}/${song.id}`, locale)}
        onClick={onClick}
        className="block"
      >
        <div className="relative aspect-square bg-subtle">
          <img className="size-full object-cover" src={assetUrl(song.jacketUrl)} alt={title} loading="lazy" />
          {badge && <ListCardBadge label={badge} position="left-2 top-2" />}
        </div>
        <div className="px-2 py-1.5 sm:px-3">
          <h3 className="truncate text-label" title={title}>{title}</h3>
          <div className="flex min-w-0 items-center gap-1">
            <p className="min-w-0 flex-1 truncate text-caption text-muted" title={song.composer}>{t(locale, "music.composer")}: {song.composer}</p>
            {song.bandId > 0 && (
              <img
                className="h-4 w-auto max-w-9 shrink-0 object-contain"
                src={assetUrl(getBandSmallIconUrl(song.bandId))}
                alt={song.bandName}
                title={song.bandName}
                onError={(event) => { event.currentTarget.hidden = true; }}
              />
            )}
            <img className="size-4 shrink-0" src={getCardTypeIconUrl(song.musicType as CardType)} alt={t(locale, `cards.attributes.${song.musicType}`)} />
          </div>
        </div>
        <div className="border-t border-divider py-1.5">
          <SongLevels locale={locale} song={song} />
        </div>
      </a>
      {track && (
        <div className="pointer-events-none absolute inset-x-0 top-0 aspect-square">
          <div className="pointer-events-auto absolute bottom-2 right-2">
            <AudioPlayButton locale={locale} track={track} className="bg-black/75 text-white" />
          </div>
        </div>
      )}
    </div>
  );
}
