"use client";

import Button from "@mui/material/Button";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import type { DeckEngineModel } from "@/lib/deck/runtime-source";
import { t } from "@/i18n";
import { deckEngine } from "@/config/assets";

export const OPEN_DECK_LIBRARY_URL = deckEngine.model.source;

export function deckSourceTree(model?: DeckEngineModel | null) {
  if (model?.name !== "ournotes-deck" || !model.source?.startsWith("https://")) return null;
  const commit = model.commit.replace(/-dirty$/, "");
  if (!/^[0-9a-f]{7,64}$/.test(commit)) return null;
  return `${model.source.replace(/\.git$/, "")}/tree/${commit}`;
}

function DeckEngineNotice({ locale, model }: { locale: AppLocale; model?: DeckEngineModel | null }) {
  const tr = (key: string) => t(locale, `deckWorkspace.engineNotice.${key}`);
  const active = model ?? deckEngine.model;
  const source = deckSourceTree(active);
  return (
    <section className="dw-notice" aria-label={tr("title")} data-testid="deck-engine-notice">
      <span className="dw-notice-icon" aria-hidden="true">
        <Icon name="info" className="h-5 w-5" />
      </span>
      <span className="dw-notice-copy" title={active.commit}>
        {t(locale, "deckWorkspace.solver.engineAttribution", { name: active.name ?? deckEngine.model.name, commit: active.version ?? active.commit.slice(0, 8) })}
      </span>
      <div className="dw-notice-actions">
        <Button variant="text" size="small" href={source ?? OPEN_DECK_LIBRARY_URL} target="_blank" rel="noopener noreferrer">
          {tr("source")}
        </Button>
      </div>
    </section>
  );
}

export default DeckEngineNotice;
