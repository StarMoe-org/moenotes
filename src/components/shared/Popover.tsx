"use client";

import { useCallback, useState, type ReactNode } from "react";
import MuiPopover from "@mui/material/Popover";

export interface PopoverRenderProps {
  close: () => void;
}

export interface PopoverProps {
  trigger: (props: {
    ref: (node: HTMLElement | null) => void;
    onClick: () => void;
    "aria-expanded": boolean;
    "aria-haspopup": true;
  }) => ReactNode;
  children: ReactNode | ((props: PopoverRenderProps) => ReactNode);
  align?: "start" | "end";
  offset?: number;
  panelClassName?: string;
  minWidth?: number;
  matchTriggerWidth?: boolean;
}

export default function Popover({
  trigger,
  children,
  align = "start",
  offset = 4,
  panelClassName = "",
  minWidth,
  matchTriggerWidth = false,
}: PopoverProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [triggerNode, setTriggerNode] = useState<HTMLElement | null>(null);
  const open = Boolean(anchor);
  const close = useCallback(() => setAnchor(null), []);
  const toggle = useCallback(() => setAnchor((current) => (current ? null : triggerNode)), [triggerNode]);
  const width = triggerNode?.getBoundingClientRect().width ?? 0;
  const horizontal = align === "end" ? "right" : "left";

  return (
    <>
      {trigger({ ref: setTriggerNode, onClick: toggle, "aria-expanded": open, "aria-haspopup": true })}
      <MuiPopover
        open={open}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal }}
        transformOrigin={{ vertical: "top", horizontal }}
        marginThreshold={8}
        slotProps={{
          paper: {
            role: "menu",
            className: `mn-popover-panel py-2 ${panelClassName}`,
            style: {
              marginTop: offset,
              ...(matchTriggerWidth ? { width } : { minWidth: minWidth ?? width }),
              maxWidth: "calc(100vw - 16px)",
            },
          },
        }}
      >
        {typeof children === "function" ? children({ close }) : children}
      </MuiPopover>
    </>
  );
}
