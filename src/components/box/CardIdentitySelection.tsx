"use client";

import { useId, useMemo, useState } from "react";
import Collapse from "@mui/material/Collapse";
import useMediaQuery from "@mui/material/useMediaQuery";
import type { AppLocale } from "@/config/locales";
import type { CardKind } from "@/lib/box/model";
import type { CardViewModel } from "@/lib/cards/data";
import type { SupportCardViewModel } from "@/lib/support-cards/data";
import { memberCardSubject, supportCardSubject, type CardFilterSubject } from "@/lib/filter/card-filter";
import { useCardView } from "@/lib/cards/use-card-view";
import { t } from "@/i18n";
import CardFilters, { useCardFilters } from "@/components/shared/CardFilters";
import { FilterSearchInput } from "@/components/shared/BaseFilters";
import { Icon } from "@/components/shared/icons";
import CardViewSwitch from "@/components/shared/CardViewSwitch";
import CollectionToolbar from "@/components/shared/CollectionToolbar";
import MemberCardItem, { MemberCardTile } from "@/components/cards/MemberCardItem";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";
import SupportCardItem, { SupportCardTile } from "@/components/support-cards/SupportCardItem";

type IdentityChoice = { kind: "member"; card: CardViewModel } | { kind: "snap"; card: SupportCardViewModel };
const describeChoice = (choice: IdentityChoice): CardFilterSubject => choice.kind === "member" ? memberCardSubject(choice.card) : supportCardSubject(choice.card);

export function toggleIdentitySelection(selectedIds: readonly string[], id: string, disabledIds: readonly string[] = []): string[] {
  if (disabledIds.includes(id)) return [...selectedIds];
  return selectedIds.includes(id) ? selectedIds.filter(value => value !== id) : [...selectedIds, id];
}

export default function CardIdentitySelection({ locale, kind, catalog, value, onChange, onCancel, disabledIds = [], allowUnknown = true, confirmLabel, clearLabel, disabledLabel,
  multiple = false, selectedIds = [], onSelectionChange, onConfirmMultiple, confirmDisabled = false, confirmBusy = false, confirmBusyLabel }: {
  locale: AppLocale; kind: CardKind; catalog: { members: readonly CardViewModel[]; snaps: readonly SupportCardViewModel[] };
  value: string | null; onChange: (id: string | null) => void; onCancel?: (() => void) | undefined;
  disabledIds?: readonly string[]; allowUnknown?: boolean; confirmLabel?: string | undefined;
  clearLabel?: string | undefined; disabledLabel?: string | undefined;
  multiple?: boolean; selectedIds?: readonly string[]; onSelectionChange?: ((ids: string[]) => void) | undefined;
  onConfirmMultiple?: (() => void) | undefined; confirmDisabled?: boolean; confirmBusy?: boolean; confirmBusyLabel?: string | undefined;
}) {
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.${key}`, values);
  const [selected, setSelected] = useState(value);
  const filterId = useId();
  const [showFilters, setShowFilters] = useState(false);
  const narrow = useMediaQuery("(max-width: 700px)");
  const { showSpoiler, now } = useSpoilerSetting();
  const choices = useMemo<IdentityChoice[]>(() => {
    const members = !showSpoiler ? catalog.members.filter(card => !isSpoiler(card.startAt, now)) : catalog.members;
    const snaps = !showSpoiler ? catalog.snaps.filter(card => !isSpoiler(card.startAt, now)) : catalog.snaps;
    return kind === "member" ? members.map(card => ({ kind: "member", card })) : snaps.map(card => ({ kind: "snap", card }));
  }, [kind, catalog, showSpoiler, now]);
  const filters = useCardFilters(choices, locale, `box-identity-${kind}`, describeChoice);
  const [view, setView] = useCardView(`box-identity-${kind}`);
  const selectedIdsForView = multiple ? selectedIds.filter(id => !disabledIds.includes(id)) : [];
  const chosen = multiple ? undefined : choices.find(choice => String(choice.card.id) === selected);
  const name = (choice: IdentityChoice) => choice.kind === "member" ? choice.card.characterName : choice.card.name;
  const focusSearch = () => requestAnimationFrame(() => document.getElementById(`${filterId}-search`)?.focus({ preventScroll: true }));
  return <section className="dw-card-identity-selection">
    <CollectionToolbar
      locale={locale}
      filter={{ expanded: showFilters, controls: filterId, onToggle: () => setShowFilters(open => !open) }}
      leading={multiple ? <div className="relative min-w-0 flex-1 basis-48">
        <label className="sr-only" htmlFor={`${filterId}-search`}>{tr("searchCards")}</label>
        <Icon name="search" className="pointer-events-none absolute left-1 top-1/2 h-6 w-6 -translate-y-1/2 text-muted" />
        <FilterSearchInput id={`${filterId}-search`} placeholder={tr("searchCards")} value={filters.filters.query}
          onChange={query => filters.setFilters(current => ({ ...current, query }))} />
      </div> : allowUnknown ? <button className="button button-flat" type="button" aria-pressed={selected === null} onClick={() => setSelected(null)}>{clearLabel ?? tr("unknown")}</button> : undefined}
    >
      <CardViewSwitch locale={locale} value={view} onChange={setView} />
    </CollectionToolbar>
    <div className="dw-card-identity-columns">
      <Collapse id={filterId} in={showFilters} orientation={narrow ? "vertical" : "horizontal"} inert={!showFilters} mountOnEnter unmountOnExit>
        <div className={narrow ? "pb-2" : "w-64 pl-4"}>
          <CardFilters locale={locale} kind={kind === "member" ? "member" : "support"} controller={filters} variant="plain" searchPlaceholder={tr("searchCards")} hideSearch={multiple}
            onReset={multiple ? () => { filters.reset(); focusSearch(); } : undefined} />
        </div>
      </Collapse>
      <div className="dw-card-identity-results">
        {!filters.sorted.length && (filters.hasActiveFilters
          ? <div className="dw-empty"><strong role="status">{tr("collection.noMatches")}</strong><button type="button" className="button button-flat" onClick={() => { filters.reset(); focusSearch(); }}>{t(locale, "filter.reset")}</button></div>
          : <p className="dw-muted">{tr("emptyCards")}</p>)}
        <ul className={`dw-card-identity-grid dw-card-identity-grid--${view}`}>{filters.sorted.map(choice => {
          const id = String(choice.card.id), disabled = disabledIds.includes(id);
          const isSelected = multiple ? selectedIdsForView.includes(id) : selected === id;
          const selection = { selected: isSelected, disabled, label: `${tr("chooseCard")}: ${name(choice)} · ${choice.card.title}`,
            onSelect: () => {
              if (multiple) onSelectionChange?.(toggleIdentitySelection(selectedIdsForView, id, disabledIds));
              else setSelected(id);
            } };
          return <li key={id} data-card-id={id} className={isSelected ? "is-selected" : ""} title={disabled ? disabledLabel ?? tr("alreadyInBox") : undefined}>
            {choice.kind === "member" ? view === "card" ? <MemberCardItem card={choice.card} locale={locale} selection={selection} /> : <MemberCardTile card={choice.card} locale={locale} selection={selection} />
              : view === "card" ? <SupportCardItem card={choice.card} locale={locale} selection={selection} /> : <SupportCardTile card={choice.card} locale={locale} selection={selection} />}
          </li>;
        })}</ul>
      </div>
    </div>
    <div className="dw-card-identity-confirm"><span aria-live="polite">{multiple ? tr("addCardsSelectedCount", { count: selectedIdsForView.length }) : chosen ? name(chosen) : clearLabel ?? tr("unknown")}{!multiple && chosen && <small>{chosen.card.title}</small>}</span>
      {onCancel && <button type="button" onClick={onCancel}>{tr("close")}</button>}
      <button type="button" className="dw-primary" disabled={multiple ? !selectedIdsForView.length || confirmDisabled || confirmBusy
        : selected === null ? !allowUnknown || confirmDisabled || confirmBusy : !chosen || disabledIds.includes(selected) || confirmDisabled || confirmBusy}
        onClick={() => multiple ? onConfirmMultiple?.() : onChange(selected)}>
        {confirmBusy ? confirmBusyLabel ?? confirmLabel ?? tr("useSelectedCard") : confirmLabel ?? tr("useSelectedCard")}
      </button>
    </div>
  </section>;
}
