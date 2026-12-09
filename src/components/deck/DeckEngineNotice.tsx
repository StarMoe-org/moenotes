"use client";

import Button from "@mui/material/Button";
import { withMd3 } from "@/components/md3/Md3Provider";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";

/** The open-source deck library: a fork of allium-deck, maintained by the community. */
export const OPEN_DECK_LIBRARY_URL = "https://github.com/empty-sekai/ournotes-deck";

/** Permanent notice on deck surfaces: Haneoka closed its source; the open library needs maintainers. */
function DeckEngineNotice({ locale }: { locale: AppLocale }) {
  const tr = (key: string) => t(locale, `deckWorkspace.engineNotice.${key}`);
  return (
    <section className="dw-md3-notice" aria-label={tr("title")} data-testid="deck-engine-notice">
      <span className="dw-md3-notice-icon" aria-hidden="true">
        <Icon name="info" className="h-5 w-5" />
      </span>
      <div className="dw-md3-notice-copy">
        <strong>{tr("title")}</strong>
        <p>{tr("body")}</p>
      </div>
      <div className="dw-md3-notice-actions">
        <Button variant="tonal" size="small" href={OPEN_DECK_LIBRARY_URL} target="_blank" rel="noopener noreferrer">
          {tr("action")}
        </Button>
      </div>
    </section>
  );
}

export default withMd3(DeckEngineNotice);
