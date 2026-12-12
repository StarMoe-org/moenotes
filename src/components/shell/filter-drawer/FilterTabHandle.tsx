"use client";

import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { useQuickFilterState } from "@/lib/filter/quick-filter-store";
import { FILTER_DRAWER_ID } from "./FilterDrawer";

interface FilterTabHandleProps {
  locale: AppLocale;
  titleKey?: string | undefined;
}

export default function FilterTabHandle({ locale, titleKey }: FilterTabHandleProps) {
  const { hasFilters, isOpen, toggle, filterTitle } = useQuickFilterState();
  if (!hasFilters && !titleKey) return null;
  const label = isOpen ? t(locale, "filter.collapse") : filterTitle || t(locale, titleKey ?? "filter.openQuickFilter");

  return (
    <Tooltip title={label}>
      <IconButton
        id={`${FILTER_DRAWER_ID}-toggle`}
        onClick={toggle}
        aria-label={label}
        aria-controls={isOpen ? FILTER_DRAWER_ID : undefined}
        aria-expanded={isOpen}
        className="!text-on-bar aria-expanded:!bg-on-bar/20"
      >
        <Icon name="filter" />
      </IconButton>
    </Tooltip>
  );
}
