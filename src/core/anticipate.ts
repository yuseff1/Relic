import type { ReferenceItem } from '../types/relic';
import { validateCaptureUrl } from './capture';

export type CapturedTextIntent =
  | { kind: 'urls'; urls: string[] }
  | { kind: 'url'; url: string }
  | { kind: 'palette'; colors: string[]; primaryHex: string; inkHex: string; title: string }
  | { kind: 'typography'; family: string; styleVariant: 'sans' | 'serif' | 'mono'; glyph: string; specimenLine: string }
  | { kind: 'note'; title: string; body: string };

export type AnticipatedActionKind =
  | 'prompt'
  | 'group-folder'
  | 'accept-direction'
  | 'reject-direction'
  | 'export-png'
  | 'copy-css'
  | 'extract-frame'
  | 'fetch-preview'
  | 'open-folder'
  | 'inspect';

export interface AnticipatedAction {
  id: string;
  label: string;
  kind: AnticipatedActionKind;
  prompt?: string;
  folderName?: string;
  itemId?: string;
  folderId?: string;
  primary?: boolean;
}

const HEX_TOKEN_RE = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
const CSS_FONT_RE = /(?:^|[;\n])\s*font-family\s*:\s*([^;\n]+)/i;
const GENERIC_TAGS = new Set(['note', 'image', 'video', 'website', 'article', 'typography', 'folder', 'imported', 'link']);

export function normalizeHex(raw: string): string {
  const clean = raw.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toUpperCase();
  }
  return `#${clean.slice(0, 6)}`.toUpperCase();
}

export function pickContrastInk(hex: string): '#111111' | '#FFFFFF' {
  const norm = normalizeHex(hex).slice(1);
  const r = parseInt(norm.slice(0, 2), 16) / 255;
  const g = parseInt(norm.slice(2, 4), 16) / 255;
  const b = parseInt(norm.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.34 ? '#111111' : '#FFFFFF';
}

function inferFontVariant(rawList: string): 'sans' | 'serif' | 'mono' {
  const lower = rawList.toLowerCase();
  if (/\b(?:mono|monospace|courier|consolas|menlo|fira code|jetbrains|ibm plex mono|sf mono)\b/.test(lower)) return 'mono';
  if (/\b(?:serif|georgia|garamond|caslon|fraunces|playfair|baskerville|times|didot|bodoni|editorial|iowan)\b/.test(lower)) return 'serif';
  return 'sans';
}

export function classifyCapturedText(raw: string): CapturedTextIntent {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'note', title: 'Untitled note', body: '' };

  // 1. Multi-URL or single-URL detection (newline or whitespace-delimited URL lists)
  const rawTokens = trimmed.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  if (rawTokens.length >= 2 && rawTokens.length <= 16) {
    const validated: string[] = [];
    const seen = new Set<string>();
    let allUrls = true;
    for (const token of rawTokens) {
      const res = validateCaptureUrl(token);
      if (!res.ok) { allUrls = false; break; }
      const key = res.canonicalUrl.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        validated.push(token);
      }
    }
    if (allUrls && validated.length >= 2) {
      return { kind: 'urls', urls: validated.slice(0, 12) };
    }
    if (allUrls && validated.length === 1) {
      return { kind: 'url', url: validated[0] };
    }
  }

  if (rawTokens.length === 1 && !/\s/.test(trimmed)) {
    const single = validateCaptureUrl(trimmed);
    if (single.ok) return { kind: 'url', url: trimmed };
  }

  // 2. Hex color / palette detection (e.g. "#D9381E" or "#171717 #F5F2EB #D9381E")
  const hexMatches = trimmed.match(HEX_TOKEN_RE);
  if (hexMatches && hexMatches.length >= 1 && hexMatches.length <= 6) {
    const remainder = trimmed.replace(HEX_TOKEN_RE, '').replace(/[\s,;/|·–—-]+/g, '');
    if (remainder.length === 0) {
      const colors = Array.from(new Set(hexMatches.map(normalizeHex)));
      const primaryHex = colors[0];
      return {
        kind: 'palette',
        colors,
        primaryHex,
        inkHex: pickContrastInk(primaryHex),
        title: colors.length === 1 ? primaryHex : `Palette · ${colors.length} tones`,
      };
    }
  }

  // 3. CSS font-family declaration (e.g. font-family: "Fraunces", Georgia, serif;)
  const cssFont = trimmed.match(CSS_FONT_RE);
  if (cssFont) {
    const list = cssFont[1].trim();
    const first = list.split(',')[0]?.replace(/['"]/g, '').trim() || '';
    if (first && !/^(?:sans-serif|serif|monospace|system-ui|inherit|initial)$/i.test(first)) {
      const styleVariant = inferFontVariant(list);
      return {
        kind: 'typography',
        family: first,
        styleVariant,
        glyph: 'Aa',
        specimenLine: `${first} · ${styleVariant} specimen`,
      };
    }
  }

  // 4. Clean prose / markdown note
  const lines = rawTokens;
  const firstLine = (lines[0] || trimmed).replace(/^#{1,6}\s+/, '').trim();
  const title = firstLine.slice(0, 72) || 'Untitled note';
  const body =
    lines.length > 1
      ? lines.slice(1).join('\n')
      : firstLine.length > 72
        ? firstLine
        : '';
  return { kind: 'note', title, body };
}

export function deriveSelectionFolderName(items: readonly ReferenceItem[]): string {
  const nonFolders = items.filter((it) => it.kind !== 'folder');
  if (!nonFolders.length) return 'Collection';

  const tagCounts = new Map<string, number>();
  for (const it of nonFolders) {
    for (const rawTag of it.tags) {
      const tag = rawTag.trim().toLowerCase();
      if (!tag || GENERIC_TAGS.has(tag)) continue;
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const threshold = Math.max(2, Math.ceil(nonFolders.length * 0.5));
  let bestTag = '';
  let bestTagCount = 0;
  for (const [tag, count] of tagCounts) {
    if (count >= threshold && count > bestTagCount) {
      bestTag = tag;
      bestTagCount = count;
    }
  }
  if (bestTag) {
    return bestTag.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  }

  const kinds = new Set(nonFolders.map((it) => it.kind));
  if (kinds.size === 1) {
    const only = nonFolders[0].kind;
    if (only === 'typography') return 'Type study';
    if (only === 'image') return 'Visual board';
    if (only === 'video') return 'Motion study';
    if (only === 'article' || only === 'note') return 'Reading notes';
    if (only === 'website') return 'Web references';
  }

  const platforms = new Set(nonFolders.map((it) => it.provenance.platform).filter(Boolean));
  if (platforms.size === 1) {
    const p = [...platforms][0]!;
    return `${p} study`;
  }

  if (kinds.has('typography') && (kinds.has('image') || kinds.has('website'))) {
    return 'Editorial direction';
  }

  return 'Reference cluster';
}

export function anticipateSelectionActions(
  selectedItems: readonly ReferenceItem[],
  opts: { allowFetchPreview?: boolean } = {},
): AnticipatedAction[] {
  if (!selectedItems.length) return [];

  if (selectedItems.length === 1) {
    const item = selectedItems[0];

    if (item.creativeDirection) {
      if (item.creativeDirection.status === 'draft') {
        return [
          { id: 'accept-dir', label: 'Accept direction', kind: 'accept-direction', itemId: item.id, primary: true },
          { id: 'export-dir', label: 'Export PNG', kind: 'export-png', itemId: item.id },
          { id: 'reject-dir', label: 'Reject', kind: 'reject-direction', itemId: item.id },
        ];
      }
      return [
        { id: 'export-dir', label: 'Export PNG', kind: 'export-png', itemId: item.id, primary: true },
        { id: 'copy-css', label: 'Copy CSS', kind: 'copy-css', itemId: item.id },
      ];
    }

    if (item.kind === 'folder' && item.folderPortal?.targetFolderId) {
      const shortName = item.title.length > 22 ? `${item.title.slice(0, 21)}…` : item.title;
      return [
        {
          id: 'open-folder',
          label: `Open “${shortName}”`,
          kind: 'open-folder',
          folderId: item.folderPortal.targetFolderId,
          primary: true,
        },
      ];
    }

    const actions: AnticipatedAction[] = [];
    if (item.kind === 'video') {
      actions.push({ id: 'extract-frame', label: 'Extract keyframe', kind: 'extract-frame', itemId: item.id, primary: true });
      actions.push({
        id: 'prompt-video',
        label: '3 visual directions',
        kind: 'prompt',
        prompt: 'Create 3 restrained visual directions inspired by the framing, motion, and contrast of this clip.',
      });
      return actions;
    }

    const hasDetails = Boolean(item.detailRegions?.length);
    if (hasDetails) {
      actions.push({
        id: 'prompt-details',
        label: 'Build from marked details',
        kind: 'prompt',
        prompt: 'Create 3 editorial directions anchored strictly to the marked detail regions on this reference.',
        primary: true,
      });
    } else if (item.typography?.classification === 'Color swatch') {
      actions.push({
        id: 'prompt-palette',
        label: '3 directions with this palette',
        kind: 'prompt',
        prompt: `Create 3 restrained visual directions built around this exact color palette (${item.typography.specimenLine}).`,
        primary: true,
      });
    } else if (item.kind === 'typography') {
      actions.push({
        id: 'prompt-type',
        label: '3 layouts with this type',
        kind: 'prompt',
        prompt: `Create 3 refined layout directions built around ${item.typography?.family || item.title} typography scale and restraint.`,
        primary: true,
      });
    } else if (item.kind === 'note' || item.kind === 'article') {
      actions.push({
        id: 'prompt-post',
        label: 'Turn into visual post',
        kind: 'prompt',
        prompt: 'Turn this reference into 3 concise LinkedIn portrait visual directions with crisp typographic hierarchy.',
        primary: true,
      });
    } else {
      actions.push({
        id: 'prompt-single',
        label: '3 directions from this',
        kind: 'prompt',
        prompt: 'Create 3 original visual directions synthesizing the framing, palette, and restraint of this reference.',
        primary: true,
      });
    }

    if (
      opts.allowFetchPreview &&
      item.provenance.archiveStatus === 'canonical-link' &&
      item.provenance.sourceUrl &&
      !item.assetId &&
      !item.fixtureSrc
    ) {
      actions.push({ id: 'fetch-preview', label: 'Fetch preview', kind: 'fetch-preview', itemId: item.id });
    } else {
      actions.push({ id: 'inspect-details', label: 'Mark details', kind: 'inspect', itemId: item.id });
    }
    return actions;
  }

  // Multi-selection (2+ items)
  const creativeRefs = selectedItems.filter((it) => it.kind !== 'folder' && !it.creativeDirection);
  const nonFolders = selectedItems.filter((it) => it.kind !== 'folder');
  const actions: AnticipatedAction[] = [];

  if (creativeRefs.length >= 1) {
    const hasDetails = creativeRefs.some((it) => Boolean(it.detailRegions?.length));
    const hasType = creativeRefs.some((it) => it.kind === 'typography');
    const hasVisual = creativeRefs.some((it) => it.kind === 'image' || it.kind === 'website' || it.kind === 'video');
    const hasText = creativeRefs.some((it) => it.kind === 'note' || it.kind === 'article');

    if (hasDetails) {
      actions.push({
        id: 'prompt-multi-details',
        label: 'Build from marked details',
        kind: 'prompt',
        prompt: 'Create 3 original directions honoring every marked detail region across the selected references.',
        primary: true,
      });
    } else if (hasType && hasVisual) {
      actions.push({
        id: 'prompt-multi-type-visual',
        label: 'Synthesize type & framing',
        kind: 'prompt',
        prompt: 'Create 3 LinkedIn portrait directions pairing the selected type scale with the visual framing and restraint.',
        primary: true,
      });
    } else if (hasText && hasVisual) {
      actions.push({
        id: 'prompt-multi-linkedin',
        label: 'Turn into LinkedIn visual',
        kind: 'prompt',
        prompt: 'Create 3 LinkedIn visual directions combining the selected writing with the visual mood and framing.',
        primary: true,
      });
    } else {
      actions.push({
        id: 'prompt-multi-synth',
        label: `3 directions from ${creativeRefs.length} selected`,
        kind: 'prompt',
        prompt: 'Create 3 restrained visual directions synthesizing the composition, typography, and palette of the selected references.',
        primary: true,
      });
    }
  }

  if (nonFolders.length >= 2 && nonFolders.length === selectedItems.length) {
    const folderName = deriveSelectionFolderName(nonFolders);
    actions.push({
      id: 'group-folder',
      label: `Group into “${folderName}”`,
      kind: 'group-folder',
      folderName,
    });
  }

  return actions.slice(0, 3);
}
