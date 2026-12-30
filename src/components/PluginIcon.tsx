import React from "react";
import { GitBranch, Database, Puzzle, Sparkles } from "lucide-react";

interface PluginIconProps {
  icon?: string | null;
  className?: string;
}

/**
 * Distinct, instantly recognizable icons for official and third-party plugins.
 * Diff Studio uses a bold split-comparison document icon (red "-" left, green "+" right)
 * so it never looks like GitBranch at a glance.
 */
export const PluginIcon: React.FC<PluginIconProps> = ({ icon, className = "w-4 h-4" }) => {
  switch (icon) {
    case "diff":
      return (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          aria-hidden="true"
        >
          {/* Left & Right split comparison frame */}
          <rect
            x="1.75"
            y="2.75"
            width="16.5"
            height="14.5"
            rx="2.6"
            stroke="#2563EB"
            strokeWidth="1.6"
            fill="rgba(37,99,235,0.08)"
          />
          {/* Bold center vertical divider */}
          <line x1="10" y1="3" x2="10" y2="17" stroke="#2563EB" strokeWidth="1.7" />
          {/* Left pane: minus / removed diff lines */}
          <line x1="4.2" y1="7.2" x2="7.8" y2="7.2" stroke="#EF4444" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="4.2" y1="10.6" x2="7.8" y2="10.6" stroke="#94A3B8" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="4.2" y1="13.6" x2="7.2" y2="13.6" stroke="#EF4444" strokeWidth="1.6" strokeLinecap="round" />
          {/* Right pane: plus / added diff lines */}
          <line x1="12.2" y1="7.2" x2="15.8" y2="7.2" stroke="#10B981" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="14" y1="5.4" x2="14" y2="9" stroke="#10B981" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="12.2" y1="11.2" x2="15.8" y2="11.2" stroke="#94A3B8" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="12.2" y1="14" x2="15.2" y2="14" stroke="#10B981" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "excel":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="2.5" width="16" height="15" rx="2.4" stroke="#16A34A" strokeWidth="1.6" fill="rgba(22,163,74,0.10)" />
          <line x1="2.5" y1="7.2" x2="17.5" y2="7.2" stroke="#16A34A" strokeWidth="1.3" />
          <line x1="2.5" y1="12.2" x2="17.5" y2="12.2" stroke="#16A34A" strokeWidth="1.1" />
          <line x1="7.5" y1="3" x2="7.5" y2="17" stroke="#16A34A" strokeWidth="1.3" />
          <line x1="12.8" y1="7.2" x2="12.8" y2="17" stroke="#16A34A" strokeWidth="1.1" />
        </svg>
      );
    case "word":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <rect x="2.5" y="2" width="15" height="16" rx="2.4" stroke="#2563EB" strokeWidth="1.6" fill="rgba(37,99,235,0.10)" />
          <line x1="5.5" y1="6.5" x2="14.5" y2="6.5" stroke="#2563EB" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="5.5" y1="10" x2="14.5" y2="10" stroke="#2563EB" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="5.5" y1="13.5" x2="11.5" y2="13.5" stroke="#2563EB" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "ppt":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="3" width="16" height="11.5" rx="2.2" stroke="#EA580C" strokeWidth="1.6" fill="rgba(234,88,12,0.10)" />
          <line x1="10" y1="14.5" x2="10" y2="17.5" stroke="#EA580C" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="6.5" y1="17.5" x2="13.5" y2="17.5" stroke="#EA580C" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="5" y="6.2" width="4.5" height="5" rx="0.8" fill="#EA580C" fillOpacity="0.65" />
          <line x1="11.5" y1="7.2" x2="15" y2="7.2" stroke="#EA580C" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="11.5" y1="10.2" x2="14.5" y2="10.2" stroke="#EA580C" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "pdf":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <rect x="2.5" y="2" width="15" height="16" rx="2.4" stroke="#E11D48" strokeWidth="1.6" fill="rgba(225,29,72,0.10)" />
          <path d="M5.5 13.5V6.8H8C9.1 6.8 9.8 7.5 9.8 8.5C9.8 9.5 9.1 10.2 8 10.2H5.5" stroke="#E11D48" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11.6 13.5V6.8H14.6M11.6 10.1H14.1" stroke="#E11D48" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "format":
      return <Sparkles className={`${className} text-violet-500`} />;
    case "crypto":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="8.8" width="12" height="8.5" rx="2.2" stroke="#0EA5E9" strokeWidth="1.6" fill="rgba(14,165,233,0.12)" />
          <path d="M6.8 8.8V6.4C6.8 4.6 8.2 3.2 10 3.2C11.8 3.2 13.2 4.6 13.2 6.4V8.8" stroke="#0EA5E9" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="10" cy="12.7" r="1.2" fill="#0EA5E9" />
        </svg>
      );
    case "packet":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="3" width="16" height="14" rx="2.4" stroke="#0284C7" strokeWidth="1.6" fill="rgba(2,132,199,0.10)" />
          <path d="M4.5 12.2L7.4 8.2L10.3 11.4L13.2 6.8L15.6 9.8" stroke="#0284C7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="4.5" y1="14.5" x2="15.5" y2="14.5" stroke="#0284C7" strokeWidth="1.2" strokeOpacity="0.6" strokeLinecap="round" />
        </svg>
      );
    case "mysql":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <ellipse cx="10" cy="5" rx="6.5" ry="2.6" stroke="#0891B2" strokeWidth="1.6" fill="rgba(8,145,178,0.14)" />
          <path d="M3.5 5V10C3.5 11.44 6.41 12.6 10 12.6C13.59 12.6 16.5 11.44 16.5 10V5" stroke="#0891B2" strokeWidth="1.6" />
          <path d="M3.5 10V15C3.5 16.44 6.41 17.6 10 17.6C13.59 17.6 16.5 16.44 16.5 15V10" stroke="#0891B2" strokeWidth="1.6" />
        </svg>
      );
    case "git":
      return <GitBranch className={`${className} text-orange-500`} />;
    case "svn":
      return <Database className={`${className} text-emerald-500`} />;
    case "vim":
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path
            d="M10 1.8L18.2 10L10 18.2L1.8 10L10 1.8Z"
            stroke="#059669"
            strokeWidth="1.6"
            fill="rgba(16,185,129,0.12)"
          />
          <path
            d="M6.4 6.6L9.6 13.8L14 6.6"
            stroke="#059669"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return <Puzzle className={`${className} text-[var(--accent)]`} />;
  }
};
