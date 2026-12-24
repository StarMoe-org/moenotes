"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import useMediaQuery from "@mui/material/useMediaQuery";
import { Icon } from "@/components/shared/icons";
import { useOverlayLayer } from "@/lib/overlay/use-overlay-layer";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string | undefined;
  closeLabel?: string;
  size?: "sm" | "md" | "lg" | "xl";
  children: ReactNode;
  headerActions?: ReactNode;
  historyNavigation?: boolean;
}

const maxWidths = { sm: "xs", md: "sm", lg: "md", xl: "lg" } as const;

const focusableSelector = [
  "a[href]",
  "button:not([disabled]):not([tabindex='-1'])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export default function Modal({
  isOpen,
  onClose,
  title,
  closeLabel = "Close",
  size = "md",
  children,
  headerActions,
  historyNavigation = true,
}: ModalProps) {
  const [mounted, setMounted] = useState(false);
  const reactId = useId();
  const modalKey = `modal-${reactId}`;
  const titleId = `${modalKey}-title`;
  const contentRef = useRef<HTMLDivElement>(null);
  const fullScreen = useMediaQuery("(max-width: 599.95px)");
  const isTop = useOverlayLayer(modalKey, isOpen, onClose, historyNavigation);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const raf = requestAnimationFrame(() => {
      const content = contentRef.current;
      if (content && isTop()) (getFocusableElements(content)[0] ?? content).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!mounted) return null;

  return (
    <Dialog
      open={isOpen}
      onClose={(_, reason) => {
        // Escape only closes the top layer (a Lightbox over this dialog closes first).
        if (reason === "escapeKeyDown" && !isTop()) return;
        onClose();
      }}
      fullWidth
      maxWidth={maxWidths[size]}
      fullScreen={fullScreen}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : closeLabel}
      className="mn-modal"
      slotProps={{ paper: { className: "mn-overlay-panel" } }}
    >
      <div className="flex shrink-0 items-center gap-2 py-3 pl-6 pr-3">
        <h2 id={titleId} className="min-w-0 flex-1 truncate font-[var(--mn-font-display)] text-heading text-ink">
          {title}
        </h2>
        {headerActions}
        <IconButton onClick={onClose} aria-label={closeLabel}>
          <Icon name="close" />
        </IconButton>
      </div>
      <div ref={contentRef} tabIndex={-1} className="mn-overlay-body min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none">
        {children}
      </div>
    </Dialog>
  );
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector))
    .filter((element) => !element.hasAttribute("disabled") && element.getAttribute("aria-hidden") !== "true");
}

export function trapFocus(event: KeyboardEvent, panel: HTMLElement | null): void {
  if (!panel) return;
  const focusable = getFocusableElements(panel);
  if (focusable.length === 0) {
    event.preventDefault();
    panel.focus({ preventScroll: true });
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!first || !last) return;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus({ preventScroll: true });
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus({ preventScroll: true });
  }
}
