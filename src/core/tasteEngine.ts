import type { CanvasComment, CanvasConnection, ReferenceItem } from '../types/relic';
import {
  colorDistanceRgb,
  hexToRgb,
  normalizeHex,
  parseHexesFromText,
} from './colorPalette';
import { isSpatialFrame } from './spatialFrames';

export interface TasteSwatchEntry {
  hex: string;
  count: number;
  sources: string[];
}

export interface LocalTasteProfile {
  itemCount: number;
  connectionCount: number;
  paletteDna: TasteSwatchEntry[];
  topTags: Array<{ tag: string; count: number }>;
  topDomains: Array<{ domain: string; count: number }>;
  typographyAffinity: Array<{ style: 'serif' | 'sans' | 'mono'; count: number }>;
  cadMaterials: Array<{ material: string; count: number }>;
  hubItems: Array<{ id: string; title: string; degree: number }>;
  openCritiques: string[];
  brief: string;
}

export interface SimilarReferenceMatch {
  item: ReferenceItem;
  score: number;
  reasons: string[];
}

const CAD_MAT_HEX: Record<string, string> = {
  sandstone: '#B59D82',
  basalt: '#3F3D3A',
  concrete: '#9E9B95',
  limestone: '#D5CDBF',
  brass: '#A68756',
  obsidian: '#1F1E22',
  clay: '#CFC9BE',
  glass: '#9AB5C4',
  timber: '#8C6747',
  terracotta: '#B56345',
  anodized: '#4B5158',
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'about',
  'page', 'study', 'untitled', 'note', 'frame', 'web', 'http', 'https', 'www', 'com',
]);

/**
 * Collects all normalized hex colors associated with a reference item
 * (extracted image palette, swatch card metadata, typography specimen, CAD materials, notes).
 */
export function getItemHexPalette(item: ReferenceItem): string[] {
  const found: string[] = [];
  const push = (raw?: string) => {
    if (!raw) return;
    const h = normalizeHex(raw);
    if (h && !found.includes(h)) found.push(h);
  };

  if (item.paletteHexes) {
    for (const hex of item.paletteHexes) push(hex);
  }
  if (item.typography?.backgroundHex) push(item.typography.backgroundHex);
  if (item.typography?.inkHex && item.typography.classification !== 'Color swatch') {
    push(item.typography.inkHex);
  }
  if (item.creativeDirection?.palette) {
    const p = item.creativeDirection.palette;
    push(p.background);
    push(p.surface);
    push(p.ink);
    push(p.accent);
  }
  if (item.cadArtifact?.parts) {
    for (const part of item.cadArtifact.parts) {
      push(part.color || CAD_MAT_HEX[part.material]);
    }
  }
  for (const hex of parseHexesFromText(`${item.subtitle ?? ''} ${item.note ?? ''}`)) {
    push(hex);
  }
  return found.slice(0, 8);
}

function tokenizeItem(item: ReferenceItem): Set<string> {
  const raw = [
    item.title,
    item.subtitle ?? '',
    item.note,
    item.provenance.domain ?? '',
    item.typography?.family ?? '',
    item.typography?.classification ?? '',
    ...item.tags,
  ]
    .join(' ')
    .toLowerCase();
  const tokens = raw.split(/[^a-z0-9]+/g).filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(tokens);
}

/**
 * Computes a 100% local, zero-AI-cost creative taste profile from the current board.
 */
export function computeLocalTasteProfile(
  items: readonly ReferenceItem[],
  connections: readonly CanvasConnection[] = [],
  comments: readonly CanvasComment[] = [],
): LocalTasteProfile {
  const contentItems = items.filter((it) => !isSpatialFrame(it) && it.kind !== 'folder');

  // 1. Cluster recurring palette colors perceptually
  const colorClusters: Array<{
    r: number;
    g: number;
    b: number;
    count: number;
    sources: Set<string>;
  }> = [];

  for (const it of contentItems) {
    const hexes = getItemHexPalette(it);
    for (const hex of hexes) {
      const rgb = hexToRgb(hex);
      if (!rgb) continue;
      let matched = false;
      for (const c of colorClusters) {
        const avg = { r: c.r / c.count, g: c.g / c.count, b: c.b / c.count };
        if (colorDistanceRgb(avg, rgb) < 42) {
          c.r += rgb.r;
          c.g += rgb.g;
          c.b += rgb.b;
          c.count += 1;
          c.sources.add(it.title);
          matched = true;
          break;
        }
      }
      if (!matched) {
        colorClusters.push({
          r: rgb.r,
          g: rgb.g,
          b: rgb.b,
          count: 1,
          sources: new Set([it.title]),
        });
      }
    }
  }

  const paletteDna: TasteSwatchEntry[] = colorClusters
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((c) => {
      const r = Math.round(c.r / c.count);
      const g = Math.round(c.g / c.count);
      const b = Math.round(c.b / c.count);
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')}`;
      return { hex, count: c.count, sources: Array.from(c.sources).slice(0, 3) };
    });

  // 2. Recurring tags, domains, typography styles, CAD materials
  const tagCounts = new Map<string, number>();
  const domainCounts = new Map<string, number>();
  const typeCounts = new Map<'serif' | 'sans' | 'mono', number>();
  const matCounts = new Map<string, number>();

  for (const it of contentItems) {
    for (const tag of it.tags) {
      const clean = tag.trim().toLowerCase();
      if (!clean || clean === 'mcp' || clean === 'frame') continue;
      tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
    }
    if (it.provenance.domain) {
      const d = it.provenance.domain.toLowerCase();
      domainCounts.set(d, (domainCounts.get(d) ?? 0) + 1);
    }
    if (it.typography?.styleVariant) {
      const sv = it.typography.styleVariant;
      typeCounts.set(sv, (typeCounts.get(sv) ?? 0) + 1);
    }
    if (it.creativeDirection?.typography.displayFamily) {
      const sv = it.creativeDirection.typography.displayFamily;
      typeCounts.set(sv, (typeCounts.get(sv) ?? 0) + 1);
    }
    if (it.cadArtifact?.parts) {
      for (const p of it.cadArtifact.parts) {
        matCounts.set(p.material, (matCounts.get(p.material) ?? 0) + 1);
      }
    }
  }

  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([tag, count]) => ({ tag, count }));

  const topDomains = Array.from(domainCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([domain, count]) => ({ domain, count }));

  const typographyAffinity = Array.from(typeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([style, count]) => ({ style, count }));

  const cadMaterials = Array.from(matCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([material, count]) => ({ material, count }));

  // 3. Connection graph hubs
  const degree = new Map<string, number>();
  for (const conn of connections) {
    degree.set(conn.sourceId, (degree.get(conn.sourceId) ?? 0) + 1);
    degree.set(conn.targetId, (degree.get(conn.targetId) ?? 0) + 1);
  }
  const byId = new Map(contentItems.map((it) => [it.id, it]));
  const hubItems = Array.from(degree.entries())
    .filter(([id]) => byId.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id, deg]) => ({ id, title: byId.get(id)!.title, degree: deg }));

  const openCritiques = comments
    .filter((c) => c.status === 'open')
    .slice(0, 5)
    .map((c) => c.body.trim())
    .filter(Boolean);

  // 4. Studio-grade concise taste brief
  const parts: string[] = [];
  if (paletteDna.length > 0) {
    parts.push(`Palette DNA: ${paletteDna.slice(0, 5).map((p) => p.hex).join(', ')}`);
  }
  if (topTags.length > 0) {
    parts.push(`Themes: ${topTags.slice(0, 5).map((t) => t.tag).join(', ')}`);
  }
  if (typographyAffinity.length > 0) {
    parts.push(`Type lean: ${typographyAffinity[0].style}`);
  }
  if (cadMaterials.length > 0) {
    parts.push(`3D materials: ${cadMaterials.slice(0, 3).map((m) => m.material).join(', ')}`);
  }
  if (hubItems.length > 0) {
    parts.push(`Anchor refs: ${hubItems.slice(0, 2).map((h) => h.title).join(' & ')}`);
  }

  return {
    itemCount: contentItems.length,
    connectionCount: connections.length,
    paletteDna,
    topTags,
    topDomains,
    typographyAffinity,
    cadMaterials,
    hubItems,
    openCritiques,
    brief: parts.length > 0 ? parts.join(' · ') : 'Collect a few images, palettes, or links to build your local taste profile.',
  };
}

/**
 * Multi-signal local similarity finder: compares color palette distance,
 * shared tags/tokens, domain/kind affinity, and connection graph distance.
 */
export function findSimilarItems(
  targetId: string,
  items: readonly ReferenceItem[],
  connections: readonly CanvasConnection[] = [],
  limit = 6,
): SimilarReferenceMatch[] {
  const target = items.find((it) => it.id === targetId);
  if (!target) return [];

  const targetPalette = getItemHexPalette(target)
    .map((h) => hexToRgb(h))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const targetTags = new Set(target.tags.map((t) => t.trim().toLowerCase()).filter(Boolean));
  const targetTokens = tokenizeItem(target);
  const directNeighbors = new Set<string>();
  for (const c of connections) {
    if (c.sourceId === targetId) directNeighbors.add(c.targetId);
    if (c.targetId === targetId) directNeighbors.add(c.sourceId);
  }

  const results: SimilarReferenceMatch[] = [];

  for (const cand of items) {
    if (cand.id === targetId || isSpatialFrame(cand) || cand.kind === 'folder') continue;
    let score = 0;
    const reasons: string[] = [];

    // 1. Direct canvas link
    if (directNeighbors.has(cand.id)) {
      score += 0.34;
      reasons.push('Linked on canvas');
    }

    // 2. Perceptual palette overlap
    if (targetPalette.length > 0) {
      const candPal = getItemHexPalette(cand)
        .map((h) => hexToRgb(h))
        .filter((c): c is NonNullable<typeof c> => Boolean(c));
      if (candPal.length > 0) {
        let closeMatches = 0;
        for (const tp of targetPalette) {
          if (candPal.some((cp) => colorDistanceRgb(tp, cp) < 62)) {
            closeMatches += 1;
          }
        }
        if (closeMatches > 0) {
          const ratio = closeMatches / Math.max(1, Math.min(targetPalette.length, candPal.length));
          score += Math.min(0.42, 0.16 + ratio * 0.26);
          reasons.push(closeMatches > 1 ? 'Matching color palette' : 'Shared accent tone');
        }
      }
    }

    // 3. Shared tags
    const sharedTags = cand.tags
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && targetTags.has(t));
    if (sharedTags.length > 0) {
      score += Math.min(0.36, sharedTags.length * 0.18);
      reasons.push(
        sharedTags.length === 1
          ? `Shared tag #${sharedTags[0]}`
          : `${sharedTags.length} shared tags`,
      );
    }

    // 4. Shared domain or text tokens
    if (target.provenance.domain && target.provenance.domain === cand.provenance.domain) {
      score += 0.18;
      reasons.push(`Same source (${target.provenance.domain})`);
    } else {
      const candTokens = tokenizeItem(cand);
      let overlap = 0;
      for (const tok of targetTokens) {
        if (candTokens.has(tok)) overlap += 1;
      }
      if (overlap >= 2) {
        score += Math.min(0.24, overlap * 0.08);
        reasons.push('Related creative vocabulary');
      }
    }

    // 5. Same category / frame affinity
    if (target.kind === cand.kind && score > 0) {
      score += 0.06;
    }
    if (target.sourceVideoId && target.sourceVideoId === cand.sourceVideoId) {
      score += 0.3;
      reasons.push('Same video sequence');
    }

    if (score >= 0.14) {
      results.push({
        item: cand,
        score: Number(Math.min(1, score).toFixed(3)),
        reasons: reasons.slice(0, 2),
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
