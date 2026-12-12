"use client";

import { useEffect, useState } from "react";
import Fab from "@mui/material/Fab";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";

export default function ScrollToTop({ locale }: { locale: AppLocale }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function update() {
      const range = document.documentElement.scrollHeight - window.innerHeight;
      setVisible(range > 0 && window.scrollY > Math.min(400, range * 0.3));
    }
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  if (!visible) return null;
  return (
    <Fab color="primary" size="small" className="mn-scroll-top mn-shell-offset !fixed bottom-4 right-[calc(var(--mn-filter-offset)+1rem)] z-30"
      aria-label={t(locale, "shell.scrollToTop")} data-scroll-to-top="" onClick={() => window.scrollTo(0, 0)}>
      <Icon name="arrowUp" />
    </Fab>
  );
}
