import type { SVGProps } from 'react';

export interface RelicIconProps extends SVGProps<SVGSVGElement> {
  size?: number;
  active?: boolean;
}

const baseProps = (size: number, props: RelicIconProps): SVGProps<SVGSVGElement> => {
  const { active: _active, size: _size, className, ...rest } = props;
  return {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
    className: className ? `shrink-0 ${className}` : 'shrink-0',
    ...rest,
  };
};

/**
 * Relic signature mark & Capture icon:
 * Open frame with a small detached top-right corner fragment returning to its shape.
 */
export function CaptureIcon({ size = 20, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M3.5 7.5V5a1.5 1.5 0 0 1 1.5-1.5h2.5" />
      <path d="M16.5 12.5V15a1.5 1.5 0 0 1-1.5 1.5h-2.5" />
      <path d="M7.5 16.5H5A1.5 1.5 0 0 1 3.5 15v-2.5" />
      <path
        d="M13 2.25h3.75a1 1 0 0 1 1 1V7"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.16 : 0}
      />
      <path d="M10 7.5v5M7.5 10h5" />
    </svg>
  );
}

/**
 * Relic brand mark (for workspace button): displaced corner fragment settling into square.
 */
export function RelicMarkIcon({ size = 18, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M3.5 9V5.5a1.5 1.5 0 0 1 1.5-1.5h4" />
      <path d="M16 11v3.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V12" />
      <rect
        x="11.75"
        y="2.75"
        width="5"
        height="5"
        rx="1.2"
        fill={active ? 'currentColor' : 'none'}
      />
    </svg>
  );
}

/**
 * Relic domain icon: Extract frame — a single offset frame cell lifting out of a filmstrip.
 */
export function ExtractFrameIcon({ size = 20, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M2.75 7.25h7.25v9.5H2.75z" />
      <path d="M2.75 9.75h2.25M2.75 14.25h2.25M10 14.25h6.75v-3.5" />
      <rect
        x="10.75"
        y="2.75"
        width="6.5"
        height="5.5"
        rx="1"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.2 : 0}
      />
    </svg>
  );
}

/**
 * Relic domain icon: Related references — two offset outlines sharing one corner.
 */
export function RelatedIcon({ size = 20, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="3" y="7" width="8.5" height="9.5" rx="1.25" />
      <path
        d="M8.5 7V4.5a1.25 1.25 0 0 1 1.25-1.25h6a1.25 1.25 0 0 1 1.25 1.25v6.75a1.25 1.25 0 0 1-1.25 1.25H11.5"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.14 : 0}
      />
    </svg>
  );
}

export function SearchIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <circle cx="8.75" cy="8.75" r="5.25" />
      <path d="M12.75 12.75 16.75 16.75" />
    </svg>
  );
}

export function PlusIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}

export function MinusIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M4.5 10h11" />
    </svg>
  );
}

export function FitIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M3.5 7V4.5a1 1 0 0 1 1-1H7M13 3.5h2.5a1 1 0 0 1 1 1V7M16.5 13v2.5a1 1 0 0 1-1 1H13M7 16.5H4.5a1 1 0 0 1-1-1V13" />
    </svg>
  );
}

export function UndoIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M7 5.5 3.5 9 7 12.5" />
      <path d="M4 9h8.25a3.75 3.75 0 0 1 0 7.5H9.5" />
    </svg>
  );
}

export function RedoIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M13 5.5 16.5 9 13 12.5" />
      <path d="M16 9H7.75a3.75 3.75 0 0 0 0 7.5h2.75" />
    </svg>
  );
}

export function ArrangeIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="3.25" y="3.25" width="5.5" height="7" rx="1" />
      <rect x="11.25" y="3.25" width="5.5" height="4.75" rx="1" />
      <rect x="3.25" y="12.75" width="5.5" height="4" rx="1" />
      <rect x="11.25" y="10.5" width="5.5" height="6.25" rx="1" />
    </svg>
  );
}

export function InspectIcon({ size = 18, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="3" y="3.5" width="14" height="13" rx="1.75" />
      <path d="M11.5 3.5v13" />
      {active && <rect x="12.5" y="5" width="3" height="10" rx="0.5" fill="currentColor" stroke="none" opacity="0.3" />}
    </svg>
  );
}

export function CloseIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M5.25 5.25 14.75 14.75M14.75 5.25 5.25 14.75" />
    </svg>
  );
}

export function TrashIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M4 5.75h12M7.5 5.75V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.75" />
      <path d="M5.5 5.75 6.25 15.5a1.5 1.5 0 0 0 1.5 1.25h4.5a1.5 1.5 0 0 0 1.5-1.25l.75-9.75" />
    </svg>
  );
}

export function ExternalLinkIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M7.5 12.5 15.5 4.5M10.5 4.5h5v5" />
      <path d="M14.5 12v3a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5h3" />
    </svg>
  );
}

export function ChevronDownIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M5.75 8.25 10 12.25l4.25-4" />
    </svg>
  );
}

/** Optically nudged 1px right toward triangle apex (per better-ui/surfaces.md). */
export function PlayIcon({ size = 18, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path
        d="M7 5.25 15.25 10 7 14.75V5.25Z"
        fill={active ? 'currentColor' : 'none'}
      />
    </svg>
  );
}

export function PauseIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M7.25 5v10M12.75 5v10" strokeWidth={1.75} />
    </svg>
  );
}

export function StepBackIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M5.5 5.5v9M14.5 5.75 8.5 10l6 4.25V5.75Z" />
    </svg>
  );
}

export function StepForwardIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M14.5 5.5v9M5.5 5.75 11.5 10l-6 4.25V5.75Z" />
    </svg>
  );
}

export function LinkIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M8.25 11.75 11.75 8.25" />
      <path d="M10.5 6.25 12 4.75a2.65 2.65 0 0 1 3.75 3.75l-1.5 1.5" />
      <path d="M9.5 13.75 8 15.25a2.65 2.65 0 0 1-3.75-3.75l1.5-1.5" />
    </svg>
  );
}

export function ImageIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="3" y="4" width="14" height="12" rx="1.75" />
      <circle cx="7.25" cy="7.75" r="1.2" />
      <path d="M3.75 14.25 7.75 10.5l2.75 2.5 2.25-2 3.5 3.25" />
    </svg>
  );
}

export function VideoIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="3" y="4.25" width="14" height="11.5" rx="1.75" />
      <path d="M8.5 7.5 13 10l-4.5 2.5V7.5Z" />
    </svg>
  );
}

export function TypographyIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M4.25 5.5V4.25h11.5V5.5M10 4.5v11.25M7.5 15.75h5" />
    </svg>
  );
}

export function NoteIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="3.5" y="3.25" width="13" height="13.5" rx="1.75" />
      <path d="M6.75 7.25h6.5M6.75 10.25h6.5M6.75 13.25h4" />
    </svg>
  );
}

export function DuplicateIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="6.5" y="6.5" width="10" height="10" rx="1.5" />
      <path d="M13.5 6.5V4.75a1.5 1.5 0 0 0-1.5-1.5H4.75a1.5 1.5 0 0 0-1.5 1.5V12a1.5 1.5 0 0 0 1.5 1.5H6.5" />
    </svg>
  );
}

export function CheckIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M4.5 10.25 8.25 14 15.5 6.25" />
    </svg>
  );
}

export function ExportIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M10 12.25V3.75M6.75 6.75 10 3.5l3.25 3.25" />
      <path d="M4 12.5v2.25a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V12.5" />
    </svg>
  );
}

export function ImportIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M10 3.5v8.5M6.75 9 10 12.25 13.25 9" />
      <path d="M4 12.5v2.25a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V12.5" />
    </svg>
  );
}

export function KeyboardIcon({ size = 18, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="2.75" y="5" width="14.5" height="10" rx="1.75" />
      <path d="M5.75 8.25h.01M8.5 8.25h.01M11.25 8.25h.01M14.25 8.25h.01M6.75 11.75h6.5" />
    </svg>
  );
}

export function WarningIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M10 3.5 17 16H3L10 3.5Z" />
      <path d="M10 8.25v3.5M10 14h.01" />
    </svg>
  );
}

export function FolderIcon({ size = 18, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path
        d="M3.25 6.25A1.5 1.5 0 0 1 4.75 4.75h3.5l1.5 1.75h5.5a1.5 1.5 0 0 1 1.5 1.5v6.25a1.5 1.5 0 0 1-1.5 1.5H4.75a1.5 1.5 0 0 1-1.5-1.5V6.25Z"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.14 : 0}
      />
    </svg>
  );
}

export function ChevronLeftIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M12.25 5.75 8 10l4.25 4.25" />
    </svg>
  );
}

export function SunIcon({ size = 17, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <circle cx="10" cy="10" r="3.25" />
      <path d="M10 3v1.5M10 15.5V17M3 10h1.5M15.5 10H17M5.05 5.05l1.06 1.06M13.89 13.89l1.06 1.06M14.95 5.05l-1.06 1.06M6.11 13.89l-1.06 1.06" />
    </svg>
  );
}

export function MoonIcon({ size = 17, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M15.25 11.75A5.75 5.75 0 0 1 8.25 4.75a5.75 5.75 0 1 0 7 7Z" />
    </svg>
  );
}

export function PaperclipIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M13.5 9.25 8.25 14.5a3 3 0 0 1-4.25-4.25l6-6a2 2 0 1 1 2.83 2.83l-5.75 5.75a1 1 0 0 1-1.41-1.41l5-5" />
    </svg>
  );
}

export function ContextStackIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="3.5" y="4" width="13" height="5" rx="1.5" />
      <rect x="3.5" y="11" width="13" height="5" rx="1.5" />
      <path d="M6.25 6.5h.01M6.25 13.5h.01" strokeWidth={2} />
    </svg>
  );
}

export function ArrowUpIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path d="M10 15.25V4.75M5.75 9 10 4.75 14.25 9" />
    </svg>
  );
}

export function StopSquareIcon({ size = 14, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="5" y="5" width="10" height="10" rx="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** First-party MCP agent node icon: central frame with two directional ports. */
export function AgentMcpIcon({ size = 17, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect
        x="6.25"
        y="6.25"
        width="7.5"
        height="7.5"
        rx="1.75"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.16 : 0}
      />
      <path d="M10 2.75v3.5M10 13.75v3.5M2.75 10h3.5M13.75 10h3.5" />
      <circle cx="10" cy="2.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="10" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** First-party directional curve connector icon for the Lines feature. */
export function ConnectLineIcon({ size = 16, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <circle cx="4.25" cy="14.25" r="2" />
      <path d="M6.25 14.25C10 14.25 10 5.75 13.75 5.75" />
      <path d="M12.25 3.75 15.25 5.75 12.25 7.75" />
    </svg>
  );
}

export function CopyIcon({ size = 15, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <rect x="6.75" y="6.75" width="9.5" height="9.5" rx="1.5" />
      <path d="M13.25 6.75V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v6.75a1.5 1.5 0 0 0 1.5 1.5h1.75" />
    </svg>
  );
}

/** First-party spatial critique pin icon: anchored bubble pointing down-left. */
export function PinCommentIcon({ size = 16, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path
        d="M10 3.5a6.25 6.25 0 0 1 0 12.5H4.25a.75.75 0 0 1-.75-.75V9.75A6.25 6.25 0 0 1 10 3.5Z"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.16 : 0}
      />
      <path d="M7.5 9.75h5" />
    </svg>
  );
}

/** First-party isometric 3D CAD monolith cube icon. */
export function CubeCadIcon({ size = 16, active = false, ...rest }: RelicIconProps) {
  return (
    <svg {...baseProps(size, rest)}>
      <path
        d="M10 2.75 16.25 6.25v7.5L10 17.25 3.75 13.75v-7.5L10 2.75Z"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.14 : 0}
      />
      <path d="M3.75 6.25 10 9.75l6.25-3.5M10 9.75v7.5" />
    </svg>
  );
}
