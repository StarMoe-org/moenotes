"use client";

import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import Modal, { type ModalProps } from "@/components/shared/Modal";

export interface DetailOverlayProps {
  locale: AppLocale;
  open: boolean;
  onClose: () => void;
  title?: string | undefined;
  closeLabel?: string | undefined;
  size?: ModalProps["size"] | undefined;
  headerActions?: ReactNode | undefined;
  children?: ReactNode;
}

export default function DetailOverlay({ locale, open, onClose, title, closeLabel, size, headerActions, children }: DetailOverlayProps) {
  return (
    <Modal isOpen={open} onClose={onClose} title={title} closeLabel={closeLabel ?? t(locale, "modal.close")} size={size ?? "lg"} headerActions={headerActions}>
      {open ? children : null}
    </Modal>
  );
}
