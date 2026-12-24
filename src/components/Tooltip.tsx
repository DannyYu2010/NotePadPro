import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";

interface TooltipProps {
  label: string;
  placement?: "top" | "bottom";
  children: React.ReactElement;
}

/**
 * Instant, viewport-clamped custom tooltip (replaces slow/unreliable WKWebView native title tooltips).
 */
export const Tooltip: React.FC<TooltipProps> = ({
  label,
  placement = "bottom",
  children,
}) => {
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number; actualPlace: "top" | "bottom" } | null>(
    null
  );

  const show = () => {
    if (!label) return;
    timerRef.current = setTimeout(() => {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      let actualPlace = placement;
      if (placement === "bottom" && r.bottom + 36 > window.innerHeight) {
        actualPlace = "top";
      } else if (placement === "top" && r.top - 36 < 0) {
        actualPlace = "bottom";
      }
      const x = Math.min(Math.max(r.left + r.width / 2, 48), window.innerWidth - 48);
      const y = actualPlace === "top" ? r.top - 6 : r.bottom + 6;
      setPos({ x, y, actualPlace });
    }, 140);
  };

  const hide = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPos(null);
  };

  return (
    <span
      ref={wrapRef}
      onMouseEnter={show}
      onMouseLeave={hide}
      onMouseDown={hide}
      className="inline-flex items-center"
    >
      {children}
      {pos &&
        createPortal(
          <div
            style={{
              left: pos.x,
              top: pos.y,
              transform:
                pos.actualPlace === "top"
                  ? "translate(-50%, -100%)"
                  : "translate(-50%, 0)",
            }}
            className="fixed z-[9999] pointer-events-none px-2 py-1 rounded-md bg-slate-900/95 text-white text-[11px] leading-tight whitespace-nowrap shadow-lg border border-white/10"
          >
            {label}
          </div>,
          document.body
        )}
    </span>
  );
};
