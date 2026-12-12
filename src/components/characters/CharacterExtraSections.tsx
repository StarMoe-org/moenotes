"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import RewardChip from "@/components/shared/RewardChip";
import MemberCardItem from "@/components/cards/MemberCardItem";
import SupportCardItem from "@/components/support-cards/SupportCardItem";
import { Empty, Panel } from "@/components/characters/CharacterSections";
import { getCharacterFaceIconUrl } from "@/lib/cards/assets";
import type { CardViewModel } from "@/lib/cards/data";
import { characterMissionText, unpackMissionRows, type CharacterExtrasData, type CharacterMissionGroup } from "@/lib/characters/relations";
import { entityLinkPath } from "@/lib/route/entity-link";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import { storyPath } from "@/lib/story/paths";

function characterHref(locale: AppLocale, id: number): string {
  return localizePath(entityLinkPath({ routeId: "characters", detailId: id }), locale);
}

export function BondPartnersPanel({ locale, extras }: { locale: AppLocale; extras: CharacterExtrasData }) {
  const assetUrl = useAssetUrl();
  const names = useMemo(() => new Map(extras.characters.map((entry) => [entry.id, entry.name])), [extras.characters]);
  const storiesByPair = useMemo(() => {
    const map = new Map<number, CharacterExtrasData["friendshipStories"]>();
    for (const story of extras.friendshipStories) map.set(story.friendshipId, [...(map.get(story.friendshipId) ?? []), story]);
    return map;
  }, [extras.friendshipStories]);
  return (
    <Panel title={t(locale, "characters.bonds.partnersTitle")}>
      {extras.partners.length === 0 ? <Empty text={t(locale, "characters.bonds.empty")} /> : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {extras.partners.map((pair) => {
            const name = names.get(pair.partnerId) ?? `#${pair.partnerId}`;
            const stories = storiesByPair.get(pair.friendshipId) ?? [];
            return (
              <li key={pair.friendshipId} className="list-card min-w-0 overflow-hidden">
                {pair.bannerUrl && <img className="aspect-[3/1] w-full bg-track object-cover" src={assetUrl(pair.bannerUrl)} alt="" loading="lazy" onError={(event) => { (event.target as HTMLElement).style.display = "none"; }} />}
                <div className="space-y-1 p-2">
                  <a href={characterHref(locale, pair.partnerId)} className="flex items-center gap-2 hover:text-primary">
                    <img className="size-8 shrink-0 rounded-full bg-track object-cover" src={assetUrl(getCharacterFaceIconUrl(pair.partnerId))} alt="" loading="lazy" />
                    <span className="min-w-0 truncate text-label text-ink">{name}</span>
                  </a>
                  {stories.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5">
                      {stories.map((story) => (
                        <li key={story.advId}>
                          <a
                            href={localizePath(storyPath(story.advId), locale)}
                            title={story.title}
                            className="interactive inline-flex min-h-8 flex-wrap items-center gap-1 px-1 text-caption text-primary hover:underline"
                          >
                            {t(locale, "characters.bonds.episode", { number: story.episodeNumber ?? "?" })}
                            {story.unlockLevel > 0 && <span className="font-medium text-muted">{t(locale, "characters.bonds.unlockLevel", { level: story.unlockLevel })}</span>}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

const MISSION_TYPE_NAMES: Readonly<Record<number, string>> = {
  12: "memberCollect", 14: "supportCollect", 16: "stampCollect", 25: "bondTotal", 42: "memberSkillLevel",
  48: "memberTraining", 54: "memberAwaken", 66: "supportLimitBreak", 80: "liveClear", 111: "uniqueSongClear",
};

const MISSION_PREVIEW_ROWS = 6;

export function CharacterMissionsPanel({ locale, characterName, extras }: { locale: AppLocale; characterName: string; extras: CharacterExtrasData }) {
  return (
    <Panel title={t(locale, "characters.missions.title")}>
      {extras.missions.length === 0 ? <Empty text={t(locale, "characters.missions.empty")} /> : (
        <div className="space-y-3">
          {extras.missions.map((group) => <MissionGroup key={group.type} locale={locale} characterName={characterName} group={group} rewards={extras.missionRewards} />)}
        </div>
      )}
    </Panel>
  );
}

function MissionGroup({ locale, characterName, group, rewards }: { locale: AppLocale; characterName: string; group: CharacterMissionGroup; rewards: CharacterExtrasData["missionRewards"] }) {
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => unpackMissionRows(group.rows), [group.rows]);
  const shown = expanded ? rows : rows.slice(0, MISSION_PREVIEW_ROWS);
  const typeKey = MISSION_TYPE_NAMES[group.type];
  const title = typeKey ? t(locale, `characters.missions.types.${typeKey}`) : group.title || t(locale, "characters.missions.typeFallback", { type: group.type });
  return (
    <section>
      <h3 className="mb-2 flex flex-wrap items-baseline gap-2 text-label text-ink">
        {title}
        <span className="text-caption tabular-nums text-muted">{t(locale, "characters.missions.count", { count: rows.length })}</span>
      </h3>
      <ul className="paper divide-y divide-divider px-3">
        {shown.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <p className="min-w-0 flex-1 basis-40 whitespace-pre-line text-sm text-ink">{characterMissionText(group.template, locale, characterName, row)}</p>
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-caption tabular-nums text-primary" title={t(locale, "characters.missions.goal")}>{row.achievementCount.toLocaleString(locale)}</span>
              {row.rewardIds.map((id, rewardIndex) => {
                const reward = rewards[String(id)];
                return reward ? <RewardChip key={`${id}:${rewardIndex}`} locale={locale} reward={reward} variant="icon" /> : null;
              })}
            </span>
          </li>
        ))}
      </ul>
      {rows.length > MISSION_PREVIEW_ROWS && (
        <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="button button-flat button-small mt-2">
          {expanded ? t(locale, "characters.missions.collapse") : t(locale, "characters.missions.expand", { count: rows.length })}
        </button>
      )}
    </section>
  );
}

export function RelatedPanels({ locale, cards, extras }: { locale: AppLocale; cards: readonly CardViewModel[]; extras: CharacterExtrasData }) {
  const assetUrl = useAssetUrl();
  return (
    <div className="space-y-3">
      <Panel title={t(locale, "characters.related.memberCards", { count: cards.length })}>
        {cards.length === 0 ? <Empty text={t(locale, "characters.noCards")} /> : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {cards.map((card) => <MemberCardItem key={card.id} card={card} locale={locale} />)}
          </div>
        )}
      </Panel>

      <Panel title={t(locale, "characters.related.supportCards", { count: extras.supportCards.length })}>
        {extras.supportCards.length === 0 ? <Empty text={t(locale, "characters.related.none")} /> : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {extras.supportCards.map((card) => <SupportCardItem key={card.id} card={card} locale={locale} />)}
          </div>
        )}
      </Panel>

      <Panel title={t(locale, "characters.related.stamps", { count: extras.stamps.length })}>
        {extras.stamps.length === 0 ? <Empty text={t(locale, "characters.related.none")} /> : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
            {extras.stamps.map((stamp) => (
              <li key={stamp.id}>
                <a href={localizePath(entityLinkPath({ routeId: "stamps", query: { id: String(stamp.id) } }), locale)} className="list-card block p-2 text-center" title={stamp.name}>
                  <img className="mx-auto aspect-square w-full object-contain" src={assetUrl(stamp.imageUrl)} alt="" loading="lazy" />
                  <span className="mt-1 block truncate text-caption text-ink">{stamp.name}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <RelatedStories locale={locale} stories={extras.stories} />

      <Panel title={t(locale, "characters.related.songs", { count: extras.songs.length })}>
        {extras.songs.length === 0 ? <Empty text={t(locale, "characters.related.none")} /> : (
          <ul className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 2xl:grid-cols-3">
            {extras.songs.map((song) => (
              <li key={song.id}>
                <a href={localizePath(entityLinkPath({ routeId: "music", detailId: song.id }), locale)} className="list-card flex items-center gap-2 p-2">
                  <img className="h-12 w-12 shrink-0 rounded bg-track object-cover" src={assetUrl(song.jacketUrl)} alt="" loading="lazy" />
                  <span className="min-w-0 line-clamp-2 text-caption text-ink">{song.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

const STORY_CATEGORY_KEYS: Readonly<Record<string, string>> = { "live-result": "liveResult" };

function RelatedStories({ locale, stories }: { locale: AppLocale; stories: CharacterExtrasData["stories"] }) {
  const groups = useMemo(() => {
    const map = new Map<string, CharacterExtrasData["stories"]>();
    for (const story of stories) map.set(story.category, [...(map.get(story.category) ?? []), story]);
    return [...map.entries()];
  }, [stories]);
  return (
    <Panel title={t(locale, "characters.related.stories", { count: stories.length })}>
      {stories.length === 0 ? <Empty text={t(locale, "characters.related.none")} /> : (
        <div className="space-y-3">
          {groups.map(([category, list]) => (
            <details key={category} open={list.length <= 30} className="group">
              <summary className="cursor-pointer select-none text-label text-ink">
                {t(locale, `story.categories.${STORY_CATEGORY_KEYS[category] ?? category}`)} <span className="text-caption tabular-nums text-muted">({list.length})</span>
              </summary>
              <ul className="mt-1 grid gap-x-3 sm:grid-cols-2">
                {list.map((story) => (
                  <li key={story.advId}>
                    <a href={localizePath(storyPath(story.advId), locale)} className="interactive block border-b border-divider py-2 hover:text-primary">
                      <span className="block truncate text-label text-ink">{story.title || `ADV ${story.advId}`}</span>
                      {story.groupTitle && story.groupTitle !== story.title && <span className="block truncate text-caption text-muted">{story.groupTitle}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </Panel>
  );
}
