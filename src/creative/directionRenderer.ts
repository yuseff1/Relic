import type { CreativeDirectionSpec, ReferenceItem } from '../types/relic';
import { capabilityRegistry, type CapabilityModule } from '../core/capabilities';
import { FORMAT_SPECS } from './directionModel';

const FONT_STACKS: Record<'sans' | 'serif' | 'mono', string> = {
  sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  serif: "'Newsreader', Georgia, 'Times New Roman', serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !cur) {
      cur = candidate;
    } else {
      lines.push(cur);
      cur = word;
      if (lines.length === maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 2 ? `${last.slice(0, -1)}…` : last;
  }
  return lines;
}

/**
 * Deterministic high-DPI graphic renderer for editable CreativeDirectionSpec cards.
 * Used both live on the Canvas2D infinite canvas and for crisp 1080px+ PNG export.
 */
export function drawCreativeDirectionCard(
  ctx: CanvasRenderingContext2D,
  spec: CreativeDirectionSpec,
  rect: { x: number; y: number; w: number; h: number },
  options?: { isExport?: boolean },
): void {
  const { x, y, w, h } = rect;
  if (w < 8 || h < 8) return;

  const { palette, typography, layout } = spec;
  const pad = Math.max(8, Math.round(Math.min(w, h) * layout.paddingRatio));
  const innerX = x + pad;
  const innerY = y + pad;
  const innerW = Math.max(12, w - pad * 2);
  const innerH = Math.max(12, h - pad * 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // 1. Background ground
  ctx.fillStyle = palette.background;
  ctx.fillRect(x, y, w, h);

  // 2. Architectural frame treatment
  if (layout.frameStyle === 'inset') {
    const inset = Math.max(4, Math.round(pad * 0.42));
    ctx.fillStyle = palette.surface;
    ctx.fillRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
    ctx.strokeStyle = palette.muted;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = Math.max(1, w / 340);
    ctx.strokeRect(x + inset + 0.5, y + inset + 0.5, w - inset * 2 - 1, h - inset * 2 - 1);
    ctx.globalAlpha = 1;
  } else if (layout.gridPreset === 'split-editorial') {
    const splitH = Math.round(h * 0.36);
    ctx.fillStyle = palette.surface;
    ctx.fillRect(x, y + h - splitH, w, splitH);
  }

  // 3. Structural Swiss / architectural grid rules
  if (layout.showGridRules && w >= 90) {
    ctx.save();
    ctx.strokeStyle = palette.ink;
    ctx.globalAlpha = 0.13;
    ctx.lineWidth = Math.max(0.75, w / 460);
    if (layout.gridPreset === 'asymmetric-swiss') {
      const colX = x + Math.round(w * 0.34);
      ctx.beginPath();
      ctx.moveTo(colX + 0.5, y + pad * 0.6);
      ctx.lineTo(colX + 0.5, y + h - pad * 0.6);
      ctx.moveTo(innerX, innerY + Math.round(innerH * 0.14) + 0.5);
      ctx.lineTo(innerX + innerW, innerY + Math.round(innerH * 0.14) + 0.5);
      ctx.stroke();
    } else if (layout.gridPreset === 'split-editorial') {
      const ruleY = y + Math.round(h * 0.64);
      ctx.beginPath();
      ctx.moveTo(x, ruleY + 0.5);
      ctx.lineTo(x + w, ruleY + 0.5);
      ctx.stroke();
    } else {
      ctx.strokeRect(innerX + 0.5, innerY + 0.5, innerW - 1, innerH - 1);
    }
    ctx.restore();
  }

  // At tiny zoomed-out LOD, show clean architectural block silhouette without unreadable micro-text
  if (w < 68) {
    ctx.fillStyle = palette.accent;
    ctx.fillRect(innerX, innerY, Math.max(8, innerW * 0.25), Math.max(2, h * 0.03));
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = 0.78;
    ctx.fillRect(innerX, innerY + innerH * 0.24, innerW * 0.8, Math.max(3, h * 0.08));
    ctx.fillRect(innerX, innerY + innerH * 0.38, innerW * 0.55, Math.max(3, h * 0.07));
    ctx.restore();
    return;
  }

  // Scale unit relative to a 340px reference width so canvas & 1080px export match proportionally
  const u = w / 340;
  const bodyFont = FONT_STACKS[typography.bodyFamily];
  const displayFont = FONT_STACKS[typography.displayFamily];
  const textAlign = layout.alignment === 'center' ? 'center' : 'left';
  const anchorX = layout.alignment === 'center' ? innerX + innerW / 2 : innerX;

  ctx.textBaseline = 'top';
  ctx.textAlign = textAlign;

  // 4. Accent bar + Kicker row
  const accentH = Math.max(2, Math.round(2.5 * u));
  const accentW = Math.round(28 * u);
  ctx.fillStyle = palette.accent;
  const showStatusBadge = !options?.isExport && w >= 150;
  const accentX = layout.alignment === 'center' && !showStatusBadge ? anchorX - accentW / 2 : innerX;
  ctx.fillRect(accentX, innerY, accentW, accentH);

  const kickerSize = Math.max(7.5, Math.round(9.5 * u));
  ctx.font = `600 ${kickerSize}px ${FONT_STACKS.mono}`;
  ctx.fillStyle = palette.muted;
  const kickerY = innerY + accentH + Math.round(8 * u);
  if (showStatusBadge) {
    const statusSpace = Math.round(62 * u);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillText(spec.kicker.toUpperCase(), innerX, kickerY, Math.max(40, innerW - statusSpace));
    ctx.textAlign = 'right';
    ctx.font = `500 ${Math.max(8, Math.round(9 * u))}px ${FONT_STACKS.mono}`;
    ctx.fillStyle = spec.status === 'accepted' ? palette.accent : palette.muted;
    const statusText = spec.status === 'accepted' ? 'ACCEPTED' : 'DRAFT';
    ctx.fillText(statusText, innerX + innerW, kickerY);
    ctx.restore();
  } else {
    ctx.fillText(spec.kicker.toUpperCase(), anchorX, kickerY, innerW);
  }

  // 5. Display Headline (driven by editable typography.scaleRatio & headlineWeight)
  const baseBodyPx = Math.max(8.5, 11.2 * u);
  const headlinePx = Math.max(12, Math.min(w * 0.115, baseBodyPx * typography.scaleRatio));
  const headlineLineH = headlinePx * 1.14;
  ctx.font = `${typography.headlineWeight} ${headlinePx}px ${displayFont}`;
  ctx.fillStyle = palette.ink;
  const headlineY =
    layout.gridPreset === 'centered-monolith'
      ? innerY + Math.round(innerH * 0.27)
      : innerY + Math.round(innerH * 0.21);
  const headlineLines = wrapCanvasText(ctx, spec.headline, innerW, 4);
  for (let i = 0; i < headlineLines.length; i++) {
    ctx.fillText(headlineLines[i], anchorX, headlineY + i * headlineLineH, innerW);
  }

  // 6. Editorial Subhead
  const afterHeadlineY = headlineY + headlineLines.length * headlineLineH + Math.round(12 * u);
  const subheadPx = Math.max(8.5, Math.round(11.5 * u));
  const subheadLineH = subheadPx * 1.42;
  ctx.font = `400 ${subheadPx}px ${bodyFont}`;
  ctx.fillStyle = palette.muted;
  const subheadY =
    layout.gridPreset === 'split-editorial'
      ? Math.max(afterHeadlineY, y + Math.round(h * 0.68))
      : afterHeadlineY;
  const subheadLines = wrapCanvasText(ctx, spec.subhead, innerW, 3);
  for (let i = 0; i < subheadLines.length; i++) {
    if (subheadY + (i + 1) * subheadLineH > innerY + innerH - Math.round(28 * u)) break;
    ctx.fillText(subheadLines[i], anchorX, subheadY + i * subheadLineH, innerW);
  }

  // 7. Footer: restraint hairline + caption + palette micro-swatches
  const footerY = innerY + innerH - Math.round(16 * u);
  if (footerY > subheadY + subheadLineH) {
    ctx.save();
    ctx.strokeStyle = palette.ink;
    ctx.globalAlpha = 0.15;
    ctx.lineWidth = Math.max(0.75, u * 0.8);
    ctx.beginPath();
    ctx.moveTo(innerX, footerY - Math.round(7 * u) + 0.5);
    ctx.lineTo(innerX + innerW, footerY - Math.round(7 * u) + 0.5);
    ctx.stroke();
    ctx.restore();

    const captionPx = Math.max(7.5, Math.round(9 * u));
    ctx.font = `500 ${captionPx}px ${FONT_STACKS.mono}`;
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'left';
    const caption = spec.caption || `${spec.angle} · ${spec.attributions.length} refs`;
    ctx.fillText(caption, innerX, footerY, innerW - Math.round(44 * u));

    // Three disciplined 6px color swatches at bottom-right
    const sw = Math.max(4, Math.round(6 * u));
    const gap = Math.max(2, Math.round(3 * u));
    const swatches = [palette.surface, palette.muted, palette.accent];
    for (let i = 0; i < swatches.length; i++) {
      const sx = innerX + innerW - (swatches.length - i) * (sw + gap) + gap;
      ctx.fillStyle = swatches[i];
      ctx.fillRect(sx, footerY + Math.round(1.5 * u), sw, sw);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 0.75;
      ctx.strokeRect(sx, footerY + Math.round(1.5 * u), sw, sw);
    }
  }

  // Outer hairline border
  if (layout.frameStyle === 'hairline' && options?.isExport) {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  ctx.restore();
}

/** Renders a CreativeDirectionSpec at full export resolution (e.g. 1080×1350) to a crisp PNG Blob. */
export async function exportDirectionToPngBlob(spec: CreativeDirectionSpec): Promise<Blob> {
  const fmt = FORMAT_SPECS[spec.format];
  const canvas = document.createElement('canvas');
  canvas.width = fmt.exportWidth;
  canvas.height = fmt.exportHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for PNG export.');
  drawCreativeDirectionCard(ctx, spec, { x: 0, y: 0, w: fmt.exportWidth, h: fmt.exportHeight }, { isExport: true });
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode PNG output.'));
    }, 'image/png');
  });
}

let registered = false;

/** Lazily registers the Canvas2D tile renderer for `'content-draft'` items (INV-024: 0 kB on boot). */
export function ensureCreativeDirectionRendererRegistered(): void {
  if (registered) return;
  registered = true;
  const mod: CapabilityModule = {
    id: '04-content-studio',
    name: 'Creative Direction Studio',
    payloadType: 'content-draft',
    itemKinds: ['note'],
    commands: [],
    migrations: [],
    renderCanvasTile(ctx: CanvasRenderingContext2D, item: ReferenceItem, rect) {
      if (!item.creativeDirection) return false;
      drawCreativeDirectionCard(ctx, item.creativeDirection, rect);
      return true;
    },
  };
  capabilityRegistry.registerLoaded(mod);
}
