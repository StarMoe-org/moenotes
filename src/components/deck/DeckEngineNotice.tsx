"use client";

import Button from "@mui/material/Button";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";

/** The open-source deck library: a fork of allium-deck, maintained by the community. */
export const OPEN_DECK_LIBRARY_URL = "https://github.com/empty-sekai/ournotes-deck";

/** Permanent notice on deck surfaces: Haneoka closed its source; the open library needs maintainers. */
function DeckEngineNotice({ locale }: { locale: AppLocale }) {
  const tr = (key: string) => t(locale, `deckWorkspace.engineNotice.${key}`);
  return (
    <section className="dw-notice" aria-label={tr("title")} data-testid="deck-engine-notice">
      <span className="dw-notice-icon" aria-hidden="true">
        <Icon name="info" className="h-5 w-5" />
      </span>
      <details className="dw-notice-copy">
        <summary>{tr("title")}</summary>
        <p>{tr("body")}</p>
      </details>
      <div className="dw-notice-actions">
        <Button variant="text" size="small" href={OPEN_DECK_LIBRARY_URL} target="_blank" rel="noopener noreferrer">
          {tr("action")}
        </Button>
      </div>
    </section>
  );
}

export default DeckEngineNotice;
