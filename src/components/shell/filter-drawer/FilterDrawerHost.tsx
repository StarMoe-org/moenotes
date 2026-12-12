"use client";

import { Component, type ReactNode, type ErrorInfo } from "react";
import type { AppLocale } from "@/config/locales";
import FilterDrawer from "./FilterDrawer";

interface FilterDrawerHostProps {
  locale: AppLocale;
  pathname: string;
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class FilterErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[FilterDrawerHost] Error rendering filter drawer:", error, info);
  }

  override render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function FilterDrawerHost({ locale, pathname }: FilterDrawerHostProps) {
  return (
    <FilterErrorBoundary key={pathname}>
      <FilterDrawer locale={locale} pathname={pathname} />
    </FilterErrorBoundary>
  );
}

export default FilterDrawerHost;
