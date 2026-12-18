import type { CameraState, CanvasConnection, ReferenceItem } from '../types/relic';
import { worldToScreen } from '../core/camera';
import {
  computeConnectionGeometry,
  computeDraftConnectionGeometry,
  getItemPorts,
  hitTestConnection,
  hitTestItemPort,
  type PortSide,
} from '../core/connections';
import { getCadPosterImage, subscribeCadPosters } from './cadPosterCache';

export { hitTestConnection, hitTestItemPort, subscribeCadPosters };
export type { PortSide };

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ell = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + ell).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + ell : '';
}

export interface ConnectionRenderContext {
  ctx: CanvasRenderingContext2D;
  connections: readonly CanvasConnection[];
  itemById: ReadonlyMap<string, ReferenceItem>;
  getEffectivePosition: (item: ReferenceItem) => { x: number; y: number };
  cam: CameraState;
  vw: number;
  vh: number;
  selectedIds: ReadonlySet<string>;
  hoverId: string | null;
  selectedConnectionId?: string | null;
  hoverConnectionId?: string | null;
  dark: boolean;
  bgColor: string;
}

export function renderCanvasConnections(c: ConnectionRenderContext): void {
  if (c.connections.length === 0) return;
  const { ctx: g, dark: d } = c;

  for (let i = 0; i < c.connections.length; i++) {
    const conn = c.connections[i];
    const src = c.itemById.get(conn.sourceId);
    const dst = c.itemById.get(conn.targetId);
    if (!src || !dst) continue;

    const sPos = c.getEffectivePosition(src);
    const dPos = c.getEffectivePosition(dst);
    const geom = computeConnectionGeometry(
      { x: sPos.x, y: sPos.y, width: src.width, height: src.height },
      { x: dPos.x, y: dPos.y, width: dst.width, height: dst.height },
    );

    const [sx, sy] = worldToScreen(geom.start.x, geom.start.y, c.cam, c.vw, c.vh);
    const [c1x, c1y] = worldToScreen(geom.cp1.x, geom.cp1.y, c.cam, c.vw, c.vh);
    const [c2x, c2y] = worldToScreen(geom.cp2.x, geom.cp2.y, c.cam, c.vw, c.vh);
    const [ex, ey] = worldToScreen(geom.end.x, geom.end.y, c.cam, c.vw, c.vh);
    const [mx, my] = worldToScreen(geom.mid.x, geom.mid.y, c.cam, c.vw, c.vh);

    const minX = Math.min(sx, ex, c1x, c2x);
    const maxX = Math.max(sx, ex, c1x, c2x);
    const minY = Math.min(sy, ey, c1y, c2y);
    const maxY = Math.max(sy, ey, c1y, c2y);
    if (maxX < -40 || minX > c.vw + 40 || maxY < -40 || minY > c.vh + 40) continue;

    const isSelectedEdge = c.selectedConnectionId === conn.id;
    const isHoveredEdge = c.hoverConnectionId === conn.id;
    const isLit =
      isSelectedEdge ||
      isHoveredEdge ||
      c.selectedIds.has(src.id) ||
      c.selectedIds.has(dst.id) ||
      c.hoverId === src.id ||
      c.hoverId === dst.id;

    g.save();
    if (isSelectedEdge) {
      g.strokeStyle = d ? 'rgba(242,242,242,0.18)' : 'rgba(23,23,23,0.14)';
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(sx, sy);
      g.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
      g.stroke();
    }

    g.strokeStyle = isSelectedEdge
      ? d
        ? '#F5F5F5'
        : '#111111'
      : isLit
        ? d
          ? 'rgba(242,242,242,0.82)'
          : 'rgba(23,23,23,0.82)'
        : d
          ? 'rgba(242,242,242,0.34)'
          : 'rgba(23,23,23,0.28)';
    g.lineWidth = isSelectedEdge ? 2.25 : isLit ? 1.75 : 1.25;
    g.lineCap = 'round';
    g.setLineDash(conn.style === 'dashed' ? [5, 4] : []);

    g.beginPath();
    g.moveTo(sx, sy);
    g.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
    g.stroke();
    g.setLineDash([]);

    g.fillStyle = g.strokeStyle;
    g.beginPath();
    g.arc(sx, sy, isSelectedEdge ? 3.5 : isLit ? 3 : 2.3, 0, Math.PI * 2);
    g.fill();

    const drawArrowHead = (px: number, py: number, angle: number) => {
      const len = isSelectedEdge ? 9.5 : isLit ? 8.5 : 7.5;
      const spread = 0.48;
      g.beginPath();
      g.moveTo(px - len * Math.cos(angle - spread), py - len * Math.sin(angle - spread));
      g.lineTo(px, py);
      g.lineTo(px - len * Math.cos(angle + spread), py - len * Math.sin(angle + spread));
      g.stroke();
    };
    if (conn.arrow !== 'none') {
      drawArrowHead(ex, ey, geom.endAngle);
      if (conn.arrow === 'both') drawArrowHead(sx, sy, geom.startAngle);
    }

    if (conn.label && c.cam.z >= 0.34) {
      const fontSize = Math.max(9.5, Math.min(11.5, Math.round(11 * Math.min(1.05, c.cam.z))));
      g.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      const label = truncateText(g, conn.label, 128);
      const tw = g.measureText(label).width;
      const padX = 9;
      const boxW = tw + padX * 2;
      const boxH = fontSize + 10;
      const bx = mx - boxW / 2;
      const by = my - boxH / 2;

      g.fillStyle = isSelectedEdge
        ? d
          ? '#F5F5F5'
          : '#111111'
        : d
          ? 'rgba(24,24,24,0.92)'
          : 'rgba(255,255,255,0.94)';
      g.beginPath();
      g.roundRect(bx, by, boxW, boxH, boxH / 2);
      g.fill();

      g.strokeStyle = isSelectedEdge
        ? d
          ? '#F5F5F5'
          : '#111111'
        : isLit
          ? d
            ? 'rgba(255,255,255,0.28)'
            : 'rgba(0,0,0,0.20)'
          : d
            ? 'rgba(255,255,255,0.12)'
            : 'rgba(0,0,0,0.09)';
      g.lineWidth = 1;
      g.stroke();

      g.fillStyle = isSelectedEdge
        ? d
          ? '#111111'
          : '#FFFFFF'
        : isLit
          ? d
            ? '#F2F2F2'
            : '#171717'
          : d
            ? '#A8A8A8'
            : '#525252';
      g.fillText(label, bx + padX, by + boxH / 2 + fontSize * 0.34);
    }
    g.restore();
  }
}

export function renderConnectionPorts(params: {
  ctx: CanvasRenderingContext2D;
  item: ReferenceItem;
  pos: { x: number; y: number };
  cam: CameraState;
  vw: number;
  vh: number;
  activeSide?: PortSide | null;
  dark: boolean;
}): void {
  const { ctx: g, item, pos, cam, vw, vh, activeSide, dark } = params;
  if (cam.z < 0.32) return;
  const ports = getItemPorts({ x: pos.x, y: pos.y, width: item.width, height: item.height });
  g.save();
  for (const p of ports) {
    const [sx, sy] = worldToScreen(p.x, p.y, cam, vw, vh);
    const isHot = activeSide === p.side;
    const r = isHot ? 5.5 : 4;
    g.beginPath();
    g.arc(sx, sy, r + 1.5, 0, Math.PI * 2);
    g.fillStyle = dark ? 'rgba(16,16,16,0.9)' : 'rgba(252,252,252,0.92)';
    g.fill();

    g.beginPath();
    g.arc(sx, sy, r, 0, Math.PI * 2);
    g.fillStyle = isHot
      ? dark
        ? '#F5F5F5'
        : '#111111'
      : dark
        ? '#1F1F1F'
        : '#FFFFFF';
    g.fill();
    g.lineWidth = isHot ? 1.75 : 1.35;
    g.strokeStyle = dark ? '#F2F2F2' : '#171717';
    g.stroke();
  }
  g.restore();
}

export function renderDraftConnection(params: {
  ctx: CanvasRenderingContext2D;
  sourceItem: ReferenceItem;
  sourcePos: { x: number; y: number };
  sourceSide: PortSide | null;
  cursorWorld: { x: number; y: number };
  targetItem?: ReferenceItem | null;
  targetPos?: { x: number; y: number } | null;
  cam: CameraState;
  vw: number;
  vh: number;
  dark: boolean;
}): void {
  const { ctx: g, sourceItem, sourcePos, sourceSide, cursorWorld, targetItem, targetPos, cam, vw, vh, dark } = params;
  const geom = computeDraftConnectionGeometry(
    { x: sourcePos.x, y: sourcePos.y, width: sourceItem.width, height: sourceItem.height },
    sourceSide,
    cursorWorld,
    targetItem && targetPos
      ? { x: targetPos.x, y: targetPos.y, width: targetItem.width, height: targetItem.height }
      : null,
  );
  const [sx, sy] = worldToScreen(geom.start.x, geom.start.y, cam, vw, vh);
  const [c1x, c1y] = worldToScreen(geom.cp1.x, geom.cp1.y, cam, vw, vh);
  const [c2x, c2y] = worldToScreen(geom.cp2.x, geom.cp2.y, cam, vw, vh);
  const [ex, ey] = worldToScreen(geom.end.x, geom.end.y, cam, vw, vh);

  g.save();
  // Highlight snapped target card outline
  if (targetItem && targetPos) {
    const [tx, ty] = worldToScreen(targetPos.x, targetPos.y, cam, vw, vh);
    const tw = targetItem.width * cam.z;
    const th = targetItem.height * cam.z;
    g.strokeStyle = dark ? '#F5F5F5' : '#111111';
    g.lineWidth = 2;
    g.strokeRect(tx - 2, ty - 2, tw + 4, th + 4);
  }

  g.strokeStyle = dark ? '#F5F5F5' : '#111111';
  g.lineWidth = 1.85;
  g.lineCap = 'round';
  g.setLineDash(targetItem ? [] : [6, 4]);
  g.beginPath();
  g.moveTo(sx, sy);
  g.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
  g.stroke();
  g.setLineDash([]);

  g.fillStyle = dark ? '#F5F5F5' : '#111111';
  g.beginPath();
  g.arc(sx, sy, 3.5, 0, Math.PI * 2);
  g.fill();

  const len = 9;
  const spread = 0.48;
  g.beginPath();
  g.moveTo(ex - len * Math.cos(geom.endAngle - spread), ey - len * Math.sin(geom.endAngle - spread));
  g.lineTo(ex, ey);
  g.lineTo(ex - len * Math.cos(geom.endAngle + spread), ey - len * Math.sin(geom.endAngle + spread));
  g.stroke();
  g.restore();
}

export function getConnectionMidpointScreen(
  conn: CanvasConnection,
  itemById: ReadonlyMap<string, ReferenceItem>,
  getPos: (item: ReferenceItem) => { x: number; y: number },
  cam: CameraState,
  vw: number,
  vh: number,
): { x: number; y: number } | null {
  const src = itemById.get(conn.sourceId);
  const dst = itemById.get(conn.targetId);
  if (!src || !dst) return null;
  const sp = getPos(src);
  const dp = getPos(dst);
  const geom = computeConnectionGeometry(
    { x: sp.x, y: sp.y, width: src.width, height: src.height },
    { x: dp.x, y: dp.y, width: dst.width, height: dst.height },
  );
  const [mx, my] = worldToScreen(geom.mid.x, geom.mid.y, cam, vw, vh);
  return { x: Math.round(mx), y: Math.round(my) };
}

export function renderSketchItem(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  dark: boolean,
  pal: {
    surfaceWebBar: string;
    surfaceFooterBorder: string;
    textPrimary: string;
    textMuted: string;
  },
): void {
  const sk = item.sketch;
  if (!sk) return;

  g.fillStyle = dark ? '#161616' : '#FFFFFF';
  g.fillRect(x, y, w, h);

  const headerH = h > 72 ? Math.max(24, Math.min(34, Math.round(30 * Math.min(1.1, zoom)))) : 0;
  const padX = Math.max(10, Math.min(16, Math.round(13 * Math.min(1.1, zoom))));
  const drawY = y + headerH;
  const drawH = Math.max(1, h - headerH);

  // Subtle architectural vellum / dark drafting surface below seamless header
  g.fillStyle = dark ? '#131312' : '#FAF9F6';
  g.fillRect(x, drawY, w, drawH);

  if (w > 90 && drawH > 60 && sk.gridStyle !== 'clean') {
    const step = Math.max(14, Math.round(20 * Math.min(1.25, Math.max(0.65, zoom))));
    g.save();
    g.beginPath();
    g.rect(x, drawY, w, drawH);
    g.clip();
    if (sk.gridStyle === 'blueprint') {
      g.strokeStyle = dark ? 'rgba(255,255,255,0.042)' : 'rgba(23,23,23,0.045)';
      g.lineWidth = 1;
      for (let gx = x + step; gx < x + w; gx += step) {
        g.beginPath();
        g.moveTo(gx, drawY);
        g.lineTo(gx, drawY + drawH);
        g.stroke();
      }
      for (let gy = drawY + step; gy < drawY + drawH; gy += step) {
        g.beginPath();
        g.moveTo(x, gy);
        g.lineTo(x + w, gy);
        g.stroke();
      }
    } else {
      g.fillStyle = dark ? 'rgba(255,255,255,0.10)' : 'rgba(23,23,23,0.10)';
      for (let gx = x + step; gx < x + w - 4; gx += step) {
        for (let gy = drawY + step; gy < drawY + drawH - 4; gy += step) {
          g.fillRect(gx, gy, 1.2, 1.2);
        }
      }
    }
    g.restore();
  }

  if (headerH > 0) {
    g.fillStyle = dark ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.92)';
    g.fillRect(x, y, w, headerH);
    g.fillStyle = pal.surfaceFooterBorder;
    g.fillRect(x + padX, y + headerH - 1, Math.max(0, w - padX * 2), 1);

    const fontSize = Math.max(9.5, Math.min(12.5, Math.round(11.5 * Math.min(1.1, zoom))));
    g.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    g.fillStyle = pal.textPrimary;
    const tagReserve = w > 140 ? 52 : 16;
    g.fillText(truncateText(g, item.title, w - padX * 2 - tagReserve), x + padX, y + headerH / 2 + fontSize * 0.34);

    if (w > 140) {
      g.font = `400 ${Math.max(9, fontSize - 1)}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      g.fillStyle = pal.textMuted;
      const tag = 'Sketch';
      const tw = g.measureText(tag).width;
      g.fillText(tag, x + w - tw - padX, y + headerH / 2 + fontSize * 0.34);
    }
  }

  const sx = w / Math.max(1, sk.viewWidth);
  const sy = drawH / Math.max(1, sk.viewHeight);
  const sMin = Math.min(sx, sy);

  g.save();
  g.beginPath();
  g.rect(x + 2, drawY + 1, Math.max(0, w - 4), Math.max(0, drawH - 2));
  g.clip();
  g.lineCap = 'round';
  g.lineJoin = 'round';

  const ink = dark ? 'rgba(242,242,242,0.82)' : 'rgba(23,23,23,0.80)';
  const softFill = dark ? 'rgba(255,255,255,0.045)' : 'rgba(23,23,23,0.04)';
  const labelInk = dark ? 'rgba(242,242,242,0.68)' : 'rgba(23,23,23,0.66)';

  // Pre-collect text shapes on similar Y bands so labels never collide horizontally
  const textShapes = sk.shapes.filter((s) => s.kind === 'text' && s.text);

  for (const sh of sk.shapes) {
    g.strokeStyle = ink;
    g.fillStyle = softFill;
    g.lineWidth = Math.max(1, 1.3 * sMin);
    g.setLineDash(sh.dashed ? [4 * sMin, 3 * sMin] : []);

    const px = x + sh.x * sx;
    const py = drawY + sh.y * sy;

    if (sh.kind === 'rect') {
      const rw = (sh.w ?? 60) * sx;
      const rh = (sh.h ?? 40) * sy;
      const rr = Math.min(3, rw * 0.12, rh * 0.12);
      g.beginPath();
      g.roundRect(px, py, rw, rh, rr);
      if (sh.filled) g.fill();
      g.stroke();
      if (sh.text && rw > 28 && rh > 14) {
        g.setLineDash([]);
        const tPx = Math.max(7.5, Math.min(11, Math.round(9.5 * sMin)));
        g.font = `500 ${tPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        g.fillStyle = labelInk;
        const lbl = truncateText(g, sh.text, rw - 10);
        const ly = rh > 48 ? py + tPx + 7 : py + Math.min(rh - 4, rh / 2 + tPx * 0.34);
        if (lbl) g.fillText(lbl, px + 6, ly);
      }
    } else if (sh.kind === 'circle') {
      const r = Math.max(2, ((sh.w ?? 24) / 2) * sMin);
      g.beginPath();
      g.arc(px, py, r, 0, Math.PI * 2);
      if (sh.filled) g.fill();
      g.stroke();
    } else if (sh.kind === 'line' || sh.kind === 'arrow') {
      const x2 = x + (sh.x2 ?? sh.x + 40) * sx;
      const y2 = drawY + (sh.y2 ?? sh.y) * sy;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(x2, y2);
      g.stroke();
      if (sh.kind === 'arrow') {
        g.setLineDash([]);
        const ang = Math.atan2(y2 - py, x2 - px);
        const al = Math.max(5, 7 * sMin);
        g.beginPath();
        g.moveTo(x2 - al * Math.cos(ang - 0.5), y2 - al * Math.sin(ang - 0.5));
        g.lineTo(x2, y2);
        g.lineTo(x2 - al * Math.cos(ang + 0.5), y2 - al * Math.sin(ang + 0.5));
        g.stroke();
      }
    } else if (sh.kind === 'text' && sh.text && w > 84) {
      g.setLineDash([]);
      g.fillStyle = labelInk;
      const tPx = Math.max(7.5, Math.min(11.5, Math.round(9.5 * sMin)));
      g.font = `500 ${tPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      // Clamp max width against any neighbor text shape on the same row to prevent overlap
      let rightBound = x + w - 10;
      for (const other of textShapes) {
        if (other !== sh && other.x > sh.x && Math.abs(other.y - sh.y) < 16) {
          rightBound = Math.min(rightBound, x + other.x * sx - 8);
        }
      }
      const maxTextW = Math.max(0, rightBound - px);
      if (maxTextW > 18) {
        g.fillText(truncateText(g, sh.text, maxTextW), px, py);
      }
    }
  }

  g.setLineDash([]);
  for (const st of sk.strokes) {
    if (st.points.length < 2) continue;
    g.strokeStyle = dark
      ? `rgba(242,242,242,${st.opacity ?? 0.84})`
      : `rgba(23,23,23,${st.opacity ?? 0.84})`;
    g.lineWidth = Math.max(1, (st.width ?? 1.8) * sMin);
    g.beginPath();
    g.moveTo(x + st.points[0][0] * sx, drawY + st.points[0][1] * sy);
    for (let i = 1; i < st.points.length; i++) {
      g.lineTo(x + st.points[i][0] * sx, drawY + st.points[i][1] * sy);
    }
    g.stroke();
  }
  g.restore();
}

export function renderLiveArtifactBacking(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  pal: {
    surfaceWeb: string;
    surfaceWebBar: string;
    surfaceFooterBorder: string;
    textPrimary: string;
    textMuted: string;
  },
): void {
  const chromeH = Math.max(24, Math.min(34, Math.round(32 * Math.min(1.1, Math.max(0.65, zoom)))));
  g.fillStyle = pal.surfaceWeb;
  g.fillRect(x, y, w, h);

  // If this is a 3D CAD item with a cached live studio snapshot, draw the actual 3D model!
  const cadPoster = item.cadArtifact ? getCadPosterImage(item.id) : null;
  if (cadPoster) {
    const bodyY = y + chromeH;
    const bodyH = Math.max(1, h - chromeH);
    const srcRatio = cadPoster.naturalWidth / Math.max(1, cadPoster.naturalHeight);
    const dstRatio = w / bodyH;
    let sx = 0;
    let sy = 0;
    let sw = cadPoster.naturalWidth;
    let sh = cadPoster.naturalHeight;
    if (srcRatio > dstRatio) {
      sw = cadPoster.naturalHeight * dstRatio;
      sx = (cadPoster.naturalWidth - sw) / 2;
    } else if (srcRatio < dstRatio) {
      sh = cadPoster.naturalWidth / dstRatio;
      sy = (cadPoster.naturalHeight - sh) / 2;
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cadPoster, sx, sy, sw, sh, x, bodyY, w, bodyH);
  } else if (item.cadArtifact && w > 80 && h > 70) {
    // Clean studio wireframe cube placeholder while Three.js boots (never "Web link")
    const bodyY = y + chromeH;
    const bodyH = Math.max(1, h - chromeH);
    g.fillStyle = pal.surfaceWeb === '#FFFFFF' ? '#F3F0EA' : '#1A1917';
    g.fillRect(x, bodyY, w, bodyH);
    const cx = x + w * 0.5;
    const cy = bodyY + bodyH * 0.46;
    const r = Math.min(w, bodyH) * 0.16;
    g.save();
    g.strokeStyle = pal.textMuted;
    g.lineWidth = 1.25;
    g.beginPath();
    // Isometric hexagon + inner Y ribs
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 3;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.moveTo(cx, cy);
    g.lineTo(cx, cy + r);
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(-Math.PI / 6) * r, cy + Math.sin(-Math.PI / 6) * r);
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos((-5 * Math.PI) / 6) * r, cy + Math.sin((-5 * Math.PI) / 6) * r);
    g.stroke();
    g.restore();

    const cadBounds = item.cadArtifact.telemetry?.bounds;
    const sub = cadBounds
      ? `3D CAD · ${cadBounds.width}×${cadBounds.depth}×${cadBounds.height}m`
      : '3D CAD Studio';
    g.font = `500 ${Math.max(9.5, Math.min(11.5, Math.round(11 * Math.min(1, zoom))))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    g.fillStyle = pal.textMuted;
    const tw = g.measureText(sub).width;
    g.fillText(truncateText(g, sub, w - 24), Math.max(x + 12, cx - tw / 2), cy + r + 20);
  }

  g.fillStyle = pal.surfaceWebBar;
  g.fillRect(x, y, w, chromeH);
  g.fillStyle = pal.surfaceFooterBorder;
  g.fillRect(x, y + chromeH, w, 1);

  if (w > 90 && h > 56) {
    const fontSize = Math.max(9.5, Math.min(12.5, Math.round(11.5 * Math.min(1.1, zoom))));
    g.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    g.fillStyle = pal.textPrimary;
    g.fillText(truncateText(g, item.title, w - 28), x + 14, y + chromeH / 2 + fontSize * 0.34);
  }
}

export function renderColorSwatchCard(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  pal: {
    surfaceType: string;
    surfaceFooterBorder: string;
    textPrimary: string;
    textMuted: string;
  },
): void {
  const meta = item.typography;
  if (!meta?.backgroundHex) return;
  const hexList = (meta.specimenLine.match(/#[0-9A-Fa-f]{6}/g) ?? [meta.backgroundHex]).slice(0, 6);
  const pad = Math.max(9, Math.min(16, Math.round(w * 0.048)));
  const scale = Math.min(1.25, Math.max(0.45, w / 280));

  if (hexList.length >= 2) {
    // Elevated Relic studio card with concentric inset rounded swatch well
    g.fillStyle = pal.surfaceType;
    g.fillRect(x, y, w, h);

    const footerH = h > 84 ? Math.max(40, Math.round(h * 0.36)) : 0;
    const wellX = x + pad;
    const wellY = y + pad;
    const wellW = Math.max(12, w - pad * 2);
    const wellH = Math.max(16, h - footerH - pad - (footerH > 0 ? Math.round(pad * 0.35) : pad));
    const innerR = Math.max(4, Math.min(10, Math.round(9 * scale)));

    g.save();
    g.beginPath();
    g.roundRect(wellX, wellY, wellW, wellH, innerR);
    g.clip();
    const bandW = wellW / hexList.length;
    for (let i = 0; i < hexList.length; i++) {
      g.fillStyle = hexList[i];
      g.fillRect(wellX + i * bandW, wellY, Math.ceil(bandW) + 0.5, wellH);
    }
    g.restore();

    // Subtle concentric hairline around the swatch well
    g.strokeStyle = pal.surfaceFooterBorder;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(wellX + 0.5, wellY + 0.5, Math.max(0, wellW - 1), Math.max(0, wellH - 1), innerR);
    g.stroke();

    if (footerH > 0) {
      const footTop = wellY + wellH;
      const titlePx = Math.max(10, Math.round(12.5 * scale));
      g.fillStyle = pal.textPrimary;
      g.font = `500 ${titlePx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      g.fillText(
        truncateText(g, item.title, w - pad * 2),
        x + pad,
        footTop + Math.round(footerH * 0.44),
      );
      const hexPx = Math.max(8.5, Math.round(10 * scale));
      g.fillStyle = pal.textMuted;
      g.font = `400 ${hexPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      g.fillText(
        truncateText(g, hexList.join(' · '), w - pad * 2),
        x + pad,
        footTop + Math.round(footerH * 0.80),
      );
    }
  } else {
    g.fillStyle = meta.backgroundHex;
    g.fillRect(x, y, w, h);
    if (w > 90 && h > 64) {
      const ink = meta.inkHex || '#FFFFFF';
      const hexPx = Math.max(12, Math.round(18 * scale));
      g.fillStyle = ink;
      g.font = `500 ${hexPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      g.fillText(meta.backgroundHex.toUpperCase(), x + pad, y + h - pad - Math.round(14 * scale));
      const subPx = Math.max(9.5, Math.round(10.5 * scale));
      g.globalAlpha = 0.72;
      g.font = `400 ${subPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      g.fillText('Color swatch', x + pad, y + h - pad + 2);
      g.globalAlpha = 1;
    }
  }
}

function drawWrappedLinesLocal(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const words = text.trim().split(/\s+/);
  let line = '';
  let lineCount = 0;
  let curY = y;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lineCount += 1;
      if (lineCount >= maxLines) {
        ctx.fillText(truncateText(ctx, `${line} ${words[i]}`, maxWidth), x, curY);
        return curY;
      }
      ctx.fillText(line, x, curY);
      line = words[i];
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(truncateText(ctx, line, maxWidth), x, curY);
  return curY;
}

export function renderArticleCard(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  pal: {
    surfaceArticle: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
  },
): void {
  g.fillStyle = pal.surfaceArticle;
  g.fillRect(x, y, w, h);
  if (w < 64 || h < 44) return;
  const pad = Math.max(12, Math.min(26, w * 0.06));
  const scale = Math.min(1.25, Math.max(0.48, w / 420));
  const kickerPx = Math.max(9, Math.round(11 * scale));
  g.fillStyle = pal.textMuted;
  g.font = `500 ${kickerPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  g.fillText(truncateText(g, item.article?.publication || item.provenance.domain || 'Editorial', w - pad * 2), x + pad, y + pad + kickerPx);
  const headPx = Math.max(12, Math.round(20 * scale));
  g.fillStyle = pal.textPrimary;
  g.font = `500 ${headPx}px "Iowan Old Style", Georgia, serif`;
  const headEndY = drawWrappedLinesLocal(g, item.title, x + pad, y + pad + kickerPx + Math.round(24 * scale), w - pad * 2, headPx * 1.24, 2);
  if (h > 105 && item.article?.excerpt) {
    const bodyPx = Math.max(10, Math.round(13 * scale));
    g.fillStyle = pal.textSecondary;
    g.font = `400 ${bodyPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    drawWrappedLinesLocal(g, item.article.excerpt, x + pad, headEndY + Math.round(24 * scale), w - pad * 2, bodyPx * 1.48, 3);
  }
  if (h > 120) {
    const footPx = Math.max(9, Math.round(11 * scale));
    g.fillStyle = pal.textMuted;
    g.font = `400 ${footPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const parts = [
      item.provenance.author,
      item.article?.readingMinutes ? `${item.article.readingMinutes} min read` : null,
      item.provenance.domain,
    ].filter(Boolean);
    g.fillText(truncateText(g, parts.join(' · '), w - pad * 2), x + pad, y + h - pad + 2);
  }
}

export function renderTypographyCard(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  dark: boolean,
  pal: {
    surfaceType: string;
    surfaceFooterBorder: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
  },
): void {
  const meta = item.typography;
  if (meta?.classification === 'Color swatch' && meta.backgroundHex) {
    renderColorSwatchCard(g, item, x, y, w, h, pal);
    return;
  }
  const useCustom = Boolean(meta?.backgroundHex && dark);
  g.fillStyle = useCustom ? meta!.backgroundHex! : pal.surfaceType;
  g.fillRect(x, y, w, h);
  if (w < 46 || h < 34) return;
  const pad = Math.max(10, Math.min(22, w * 0.075));
  const scale = Math.min(1.4, Math.max(0.42, w / 280));
  const fontFamily =
    meta?.styleVariant === 'serif'
      ? '"Iowan Old Style", Georgia, serif'
      : meta?.styleVariant === 'mono'
        ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
        : '-apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  const glyphPx = Math.max(18, Math.round(62 * scale));
  g.fillStyle = useCustom && meta?.inkHex ? meta.inkHex : pal.textPrimary;
  g.font = `400 ${glyphPx}px ${fontFamily}`;
  g.fillText(meta?.specimenGlyph || 'Ag', x + pad, y + pad + glyphPx * 0.86);
  if (w > 110 && h > 84) {
    const linePx = Math.max(10, Math.round(13 * scale));
    g.fillStyle = pal.textSecondary;
    g.font = `400 ${linePx}px ${fontFamily}`;
    g.fillText(truncateText(g, meta?.specimenLine || item.title, w - pad * 2), x + pad, y + h - pad - Math.round(20 * scale));
    g.fillStyle = pal.surfaceFooterBorder;
    g.fillRect(x + pad, y + h - pad - Math.round(13 * scale), w - pad * 2, 1);
    const metaPx = Math.max(9, Math.round(10.5 * scale));
    g.fillStyle = pal.textMuted;
    g.font = `400 ${metaPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const footer = [meta?.family || item.title, meta?.weights].filter(Boolean).join(' · ');
    g.fillText(truncateText(g, footer, w - pad * 2), x + pad, y + h - pad + 2);
  }
}

export function renderNoteCard(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  dark: boolean,
  pal: {
    surfaceNote: string;
    surfaceWebBar: string;
    surfaceFooterBorder: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
  },
): void {
  if (item.sketch) {
    renderSketchItem(g, item, x, y, w, h, zoom, dark, pal);
    return;
  }
  g.fillStyle = pal.surfaceNote;
  g.fillRect(x, y, w, h);
  if (w < 54 || h < 40) return;
  const pad = Math.max(14, Math.min(22, Math.round(w * 0.068)));
  const scale = Math.min(1.2, Math.max(0.5, w / 280));
  let curY = y + pad;
  if (h > 110) {
    const kickerPx = Math.max(9, Math.round(10.5 * scale));
    g.fillStyle = pal.textMuted;
    g.font = `500 ${kickerPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const kicker = item.tags?.length ? item.tags.slice(0, 2).join(' · ') : 'Note';
    g.fillText(truncateText(g, kicker, w - pad * 2), x + pad, curY + kickerPx);
    curY += kickerPx + Math.round(12 * scale);
  }
  const titlePx = Math.max(11, Math.round(15 * scale));
  g.fillStyle = pal.textPrimary;
  g.font = `600 ${titlePx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  const nextY = drawWrappedLinesLocal(g, item.title, x + pad, curY + titlePx, w - pad * 2, titlePx * 1.28, 2);
  if (item.note && h > 76) {
    const bodyPx = Math.max(10, Math.round(12.5 * scale));
    const lineH = bodyPx * 1.48;
    const startY = nextY + bodyPx + Math.round(8 * scale);
    const availH = y + h - pad - startY;
    if (availH >= bodyPx * 0.6) {
      const maxLines = Math.max(1, Math.min(4, Math.floor(availH / lineH) + 1));
      g.fillStyle = pal.textSecondary;
      g.font = `400 ${bodyPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      drawWrappedLinesLocal(g, item.note, x + pad, startY, w - pad * 2, lineH, maxLines);
    }
  }
}

export function renderWebsiteSpecimen(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  mediaH: number,
  footerH: number,
  zoom: number,
  pal: {
    surfaceWeb: string;
    surfaceWebBar: string;
    surfaceFooter: string;
    surfaceFooterBorder: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
  },
  drawBody: boolean,
): void {
  const totalH = mediaH + footerH;
  if (drawBody) {
    // Clean single-surface Relic editorial link card (no awkward double-bar chrome)
    g.fillStyle = pal.surfaceWeb;
    g.fillRect(x, y, w, totalH);
    if (w > 70 && totalH > 54) {
      const pad = Math.max(14, Math.min(24, Math.round(w * 0.065)));
      const scale = Math.min(1.22, Math.max(0.52, w / 340));
      const kickerPx = Math.max(9.5, Math.round(11 * scale));
      g.fillStyle = pal.textMuted;
      g.font = `500 ${kickerPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      g.fillText(truncateText(g, item.provenance.domain || 'Reference', w - pad * 2), x + pad, y + pad + kickerPx);

      g.fillStyle = pal.textPrimary;
      const titlePx = Math.max(12, Math.round(18 * scale));
      g.font = `600 ${titlePx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      const headEndY = drawWrappedLinesLocal(
        g,
        item.title,
        x + pad,
        y + pad + kickerPx + Math.round(24 * scale),
        w - pad * 2,
        titlePx * 1.28,
        3,
      );

      if (totalH > 120 && (item.note || item.subtitle)) {
        const subPx = Math.max(10, Math.round(12.5 * scale));
        g.fillStyle = pal.textSecondary;
        g.font = `400 ${subPx}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
        drawWrappedLinesLocal(
          g,
          item.subtitle || item.note,
          x + pad,
          headEndY + Math.round(20 * scale),
          w - pad * 2,
          subPx * 1.48,
          3,
        );
      }
    }
    return;
  }
  if (footerH > 0) {
    g.fillStyle = pal.surfaceFooter;
    g.fillRect(x, y + mediaH, w, footerH);
    g.fillStyle = pal.surfaceFooterBorder;
    g.fillRect(x, y + mediaH, w, 1);
    const fontSize = Math.max(9.5, Math.min(12, Math.round(11 * zoom)));
    g.font = `400 ${fontSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    g.fillStyle = pal.textSecondary;
    g.fillText(truncateText(g, item.provenance.domain || item.title, w - 24), x + 12, y + mediaH + footerH / 2 + fontSize * 0.34);
  }
}

export function renderVideoOverlay(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  previewSec: number,
  duration: number,
  activePreview: boolean,
): void {
  if (w <= 76 || h <= 44) return;
  const progress = Math.max(0, Math.min(1, previewSec / Math.max(0.1, duration)));
  const s = Math.max(0, Math.floor(activePreview ? previewSec : duration));
  const tc = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const fontSize = Math.max(10, Math.min(12, Math.round(11 * Math.max(0.85, zoom))));
  g.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const tw = g.measureText(tc).width;
  const chipW = tw + 12;
  const chipH = fontSize + 8;
  const cx = x + w - chipW - 8;
  const cy = y + h - chipH - (activePreview ? 10 : 8);
  g.fillStyle = 'rgba(16, 16, 16, 0.84)';
  g.beginPath();
  g.roundRect(cx, cy, chipW, chipH, 4);
  g.fill();
  g.fillStyle = '#F2F2F2';
  g.fillText(tc, cx + 6, cy + chipH - 5);
  if (activePreview) {
    g.fillStyle = 'rgba(255, 255, 255, 0.25)';
    g.fillRect(x, y + h - 3, w, 3);
    g.fillStyle = '#FFFFFF';
    g.fillRect(x, y + h - 3, w * progress, 3);
  }
}

export function renderFolderCard(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  selected: boolean,
  folderArt: HTMLImageElement | undefined,
  pal: {
    folderSelectedBg: string;
    folderSelectedText: string;
    textPrimary: string;
    textSecondary: string;
  },
): void {
  const font = Math.min(20, Math.max(11, Math.round(h * 0.08)));
  const caption = Math.min(h * 0.4, font + 14);
  const scale = Math.min(w / 348, (h - caption) / 276);
  const center = x + w / 2;
  if (folderArt?.naturalWidth) {
    g.drawImage(folderArt, center - 174 * scale, y + (h - caption) / 2 - 138 * scale, 348 * scale, 276 * scale);
  } else {
    g.fillStyle = pal.textSecondary;
    g.fillRect(center - 100 * scale, y + 75 * scale, 200 * scale, 145 * scale);
  }
  g.font = `500 ${font}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  const count = item.folderPortal?.itemCount;
  const suffix = count && w >= 120 ? `  ·  ${count}` : '';
  const name = truncateText(g, item.title, Math.max(36, w - g.measureText(suffix).width - 12));
  const labelWidth = g.measureText(name + suffix).width;
  const left = center - labelWidth / 2;
  const baseline = y + h - caption + Math.max(font + 4, caption - 4);
  if (selected) {
    g.fillStyle = pal.folderSelectedBg;
    g.beginPath();
    g.roundRect(left - 6, baseline - font - 2, labelWidth + 12, font + 7, 5);
    g.fill();
  }
  g.fillStyle = selected ? pal.folderSelectedText : pal.textPrimary;
  g.fillText(name, left, baseline);
  if (suffix) {
    g.fillStyle = selected ? pal.folderSelectedText : pal.textSecondary;
    g.fillText(suffix, left + g.measureText(name).width, baseline);
  }
}

export function renderPortsOverlay(params: {
  ctx: CanvasRenderingContext2D;
  itemById: ReadonlyMap<string, ReferenceItem>;
  getPos: (it: ReferenceItem) => { x: number; y: number };
  cam: CameraState;
  vw: number;
  vh: number;
  dark: boolean;
  connectDraft: {
    sourceId: string;
    sourceSide: PortSide | null;
    cursorWorld: { x: number; y: number };
    targetId: string | null;
  } | null;
  hoverPort: { itemId: string; side: PortSide } | null;
  hoverId: string | null;
  selectedIds: ReadonlySet<string>;
}): void {
  const { ctx, itemById, getPos, cam, vw, vh, dark, connectDraft, hoverPort, hoverId, selectedIds } = params;
  if (connectDraft) {
    const src = itemById.get(connectDraft.sourceId);
    const dst = connectDraft.targetId ? itemById.get(connectDraft.targetId) ?? null : null;
    if (!src) return;
    const srcPos = getPos(src);
    renderConnectionPorts({ ctx, item: src, pos: srcPos, cam, vw, vh, activeSide: connectDraft.sourceSide, dark });
    if (dst) renderConnectionPorts({ ctx, item: dst, pos: getPos(dst), cam, vw, vh, dark });
    renderDraftConnection({
      ctx,
      sourceItem: src,
      sourcePos: srcPos,
      sourceSide: connectDraft.sourceSide,
      cursorWorld: connectDraft.cursorWorld,
      targetItem: dst,
      targetPos: dst ? getPos(dst) : null,
      cam,
      vw,
      vh,
      dark,
    });
    return;
  }
  const portItemId =
    hoverPort?.itemId ?? hoverId ?? (selectedIds.size === 1 ? selectedIds.values().next().value ?? null : null);
  const portItem = portItemId ? itemById.get(portItemId) : null;
  if (portItem) {
    renderConnectionPorts({
      ctx,
      item: portItem,
      pos: getPos(portItem),
      cam,
      vw,
      vh,
      activeSide: hoverPort?.itemId === portItem.id ? hoverPort.side : null,
      dark,
    });
  }
}

export function renderHoverCaption(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  maxWidth: number,
  pal: { captionBg: string; captionText: string },
): void {
  g.font = '500 12px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  const label = truncateText(g, item.title, Math.max(160, maxWidth));
  const boxW = g.measureText(label).width + 16;
  g.fillStyle = pal.captionBg;
  g.beginPath();
  g.roundRect(x, y, boxW, 24, 12);
  g.fill();
  g.fillStyle = pal.captionText;
  g.fillText(label, x + 8, y + 16);
}

export function renderImagePlaceholder(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  failed: boolean,
  pal: { placeholder: string; textMuted: string },
): void {
  g.fillStyle = pal.placeholder;
  g.fillRect(x, y, w, h);
  if (w > 90 && h > 50) {
    g.fillStyle = pal.textMuted;
    const sz = Math.max(10, Math.min(13, Math.round(12 * zoom)));
    g.font = `400 ${sz}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const label = failed
      ? 'Preview unavailable'
      : item.provenance.archiveStatus === 'canonical-link'
        ? item.provenance.domain || 'Saved link'
        : 'Loading…';
    g.fillText(truncateText(g, label, w - 24), x + 12, y + h / 2 + 4);
  }
}

const FRAME_TINTS: Record<string, { lightBg: string; darkBg: string; lightBorder: string; darkBorder: string }> = {
  neutral: {
    lightBg: 'rgba(23, 23, 23, 0.028)',
    darkBg: 'rgba(255, 255, 255, 0.032)',
    lightBorder: 'rgba(23, 23, 23, 0.11)',
    darkBorder: 'rgba(255, 255, 255, 0.13)',
  },
  warm: {
    lightBg: 'rgba(181, 146, 108, 0.06)',
    darkBg: 'rgba(196, 162, 122, 0.065)',
    lightBorder: 'rgba(166, 130, 88, 0.22)',
    darkBorder: 'rgba(205, 174, 134, 0.22)',
  },
  sand: {
    lightBg: 'rgba(188, 165, 132, 0.07)',
    darkBg: 'rgba(188, 165, 132, 0.075)',
    lightBorder: 'rgba(168, 142, 108, 0.24)',
    darkBorder: 'rgba(202, 176, 140, 0.24)',
  },
  cool: {
    lightBg: 'rgba(110, 140, 168, 0.055)',
    darkBg: 'rgba(130, 162, 192, 0.065)',
    lightBorder: 'rgba(100, 132, 162, 0.2)',
    darkBorder: 'rgba(140, 172, 202, 0.22)',
  },
  slate: {
    lightBg: 'rgba(84, 92, 104, 0.048)',
    darkBg: 'rgba(148, 158, 172, 0.055)',
    lightBorder: 'rgba(84, 92, 104, 0.16)',
    darkBorder: 'rgba(156, 166, 180, 0.18)',
  },
};

export function renderSpatialFrame(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  dark: boolean,
  isSelected: boolean,
  isHovered: boolean,
  memberCount: number,
  pal: { accent: string; textPrimary: string; textSecondary: string },
): void {
  const tintKey = item.frame?.tint || 'neutral';
  const t = FRAME_TINTS[tintKey] ?? FRAME_TINTS.neutral;
  const r = Math.min(Math.min(w, h) * 0.16, Math.max(8, Math.min(22, Math.round(20 * Math.min(1.15, Math.max(0.45, zoom))))));

  g.save();
  g.fillStyle = dark ? t.darkBg : t.lightBg;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();

  g.strokeStyle = isSelected ? pal.accent : dark ? t.darkBorder : t.lightBorder;
  g.lineWidth = isSelected ? 1.5 : isHovered ? 1.25 : 1;
  if (!isSelected && !isHovered) {
    g.setLineDash([6, 4]);
  }
  g.beginPath();
  g.roundRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1), r);
  g.stroke();
  g.setLineDash([]);

  // Clean top-left title pill inside frame header band
  if (w > 84 && h > 44) {
    const labelText = item.frame?.label || item.title || 'Section';
    const fontSize = Math.max(9.5, Math.min(13, Math.round(12 * Math.min(1.15, Math.max(0.65, zoom)))));
    g.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    const countSuffix = memberCount > 0 ? ` · ${memberCount}` : '';
    const maxW = Math.max(40, w - 34);
    const full = truncateText(g, `${labelText}${countSuffix}`, maxW);
    const pillPadX = Math.max(8, Math.round(10 * Math.min(1.1, zoom)));
    const pillH = Math.max(18, Math.round(fontSize + 10));
    const pillW = Math.min(w - 20, g.measureText(full).width + pillPadX * 2);
    const px = x + Math.max(10, Math.round(14 * Math.min(1.1, zoom)));
    const py = y + Math.max(8, Math.round(11 * Math.min(1.1, zoom)));

    g.fillStyle = dark ? 'rgba(26, 26, 28, 0.88)' : 'rgba(255, 255, 255, 0.92)';
    g.strokeStyle = isSelected ? pal.accent : dark ? 'rgba(255,255,255,0.12)' : 'rgba(23,23,23,0.1)';
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(px, py, pillW, pillH, pillH / 2);
    g.fill();
    g.stroke();

    g.fillStyle = pal.textPrimary;
    g.fillText(full, px + pillPadX, py + pillH / 2 + fontSize * 0.34);
  }
  g.restore();
}

export function renderWebsiteCard(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  source: CanvasImageSource | null,
  pal: Parameters<typeof renderWebsiteSpecimen>[8] & Parameters<typeof renderLiveArtifactBacking>[7],
): void {
  const hasFooter = h > 80 && zoom >= 0.34;
  const footerH = hasFooter ? Math.min(28, Math.max(20, Math.round(24 * Math.min(1.1, zoom)))) : 0;
  const mediaH = h - footerH;

  if (item.liveArtifact || item.cadArtifact) {
    renderLiveArtifactBacking(g, item, x, y, w, h, zoom, pal);
    return;
  }

  if (source) {
    const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : (source as ImageBitmap).width;
    const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : (source as ImageBitmap).height;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    if (srcW > 0 && srcH > 0 && w > 0 && mediaH > 0) {
      const srcRatio = srcW / srcH;
      const dstRatio = w / mediaH;
      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;
      if (srcRatio > dstRatio) {
        sw = srcH * dstRatio;
        sx = (srcW - sw) / 2;
      } else if (srcRatio < dstRatio) {
        sh = srcW / dstRatio;
        sy = (srcH - sh) / 2;
      }
      g.drawImage(source, sx, sy, sw, sh, x, y, w, mediaH);
    } else {
      g.drawImage(source, x, y, w, mediaH);
    }
  } else {
    renderWebsiteSpecimen(g, item, x, y, w, mediaH, footerH, zoom, pal, true);
    return;
  }

  if (hasFooter) {
    renderWebsiteSpecimen(g, item, x, y, w, mediaH, footerH, zoom, pal, false);
  }
}

const syntheticPreviewCache = new Map<string, { canvas: HTMLCanvasElement; sec: number }>();
let synthVideoMod: typeof import('../core/videoSynthesizer') | null = null;
let synthVideoLoading = false;

export function renderVideoCard(
  g: CanvasRenderingContext2D,
  item: ReferenceItem,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom: number,
  previewSec: number,
  activePreview: boolean,
  source: CanvasImageSource | null,
  placeholderColor: string,
  onReady: () => void,
): void {
  const duration = item.video?.durationSec ?? 8;
  if (item.video?.syntheticPreset) {
    let cached = syntheticPreviewCache.get(item.id);
    if (!cached) {
      const off = document.createElement('canvas');
      off.width = 480;
      off.height = 270;
      cached = { canvas: off, sec: -1 };
      syntheticPreviewCache.set(item.id, cached);
    }
    if (Math.abs(cached.sec - previewSec) > 0.03) {
      if (!synthVideoMod) {
        if (!synthVideoLoading) {
          synthVideoLoading = true;
          void import('../core/videoSynthesizer').then((mod) => {
            synthVideoMod = mod;
            onReady();
          });
        }
      } else {
        const octx = cached.canvas.getContext('2d');
        if (octx) {
          synthVideoMod.renderSyntheticVideoFrame(
            octx,
            previewSec,
            duration,
            cached.canvas.width,
            cached.canvas.height,
            item.video.syntheticPreset,
          );
          cached.sec = previewSec;
        }
      }
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cached.canvas, x, y, w, h);
  } else if (source) {
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = w > 180 ? 'high' : 'medium';
    g.drawImage(source, x, y, w, h);
  } else {
    g.fillStyle = placeholderColor;
    g.fillRect(x, y, w, h);
  }
  renderVideoOverlay(g, x, y, w, h, zoom, previewSec, duration, activePreview);
}

const SHADOW_BLEED = 20;
const shadowCache = new Map<string, HTMLCanvasElement>();

export function renderNineSliceShadow(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number,
  shadowColor: string,
): void {
  let img = shadowCache.get(shadowColor);
  if (!img) {
    const sb = SHADOW_BLEED;
    img = document.createElement('canvas');
    img.width = sb * 6;
    img.height = sb * 6;
    const s = img.getContext('2d');
    if (s) {
      s.shadowColor = shadowColor;
      s.shadowBlur = sb * 0.92;
      s.shadowOffsetX = sb * 6;
      s.fillStyle = '#000';
      s.beginPath();
      s.roundRect(sb - sb * 6, sb, sb * 4, sb * 4, 14);
      s.fill();
    }
    shadowCache.set(shadowColor, img);
  }
  const sb = SHADOW_BLEED;
  const rx = x - sb;
  const ry = y - sb + 8;
  const rw = w + sb * 2;
  const rh = h + sb * 2;
  const e = sb * 2;
  g.save();
  g.globalAlpha = alpha;
  if (rw < e * 2 || rh < e * 2) {
    g.drawImage(img, rx, ry, rw, rh);
  } else {
    const xs = [0, e, sb * 4, sb * 6];
    const dx = [rx, rx + e, rx + rw - e, rx + rw];
    const dy = [ry, ry + e, ry + rh - e, ry + rh];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        g.drawImage(
          img,
          xs[i],
          xs[j],
          xs[i + 1] - xs[i],
          xs[j + 1] - xs[j],
          dx[i],
          dy[j],
          dx[i + 1] - dx[i],
          dy[j + 1] - dy[j],
        );
      }
    }
  }
  g.restore();
}

export function renderDragOverlays(
  g: CanvasRenderingContext2D,
  snapGuides: ReadonlyArray<{ axis: 'x' | 'y'; pos: number; from: number; to: number }>,
  marqueeRect: { x0: number; y0: number; x1: number; y1: number } | null,
  cam: CameraState,
  vw: number,
  vh: number,
  pal: { snapGuide: string; marqueeFill: string; accent: string },
): void {
  if (snapGuides.length > 0) {
    g.save();
    g.strokeStyle = pal.snapGuide;
    g.lineWidth = 1;
    for (const guide of snapGuides) {
      g.beginPath();
      if (guide.axis === 'x') {
        const [sx, sy0] = worldToScreen(guide.pos, guide.from, cam, vw, vh);
        const [, sy1] = worldToScreen(guide.pos, guide.to, cam, vw, vh);
        g.moveTo(Math.round(sx) + 0.5, sy0);
        g.lineTo(Math.round(sx) + 0.5, sy1);
      } else {
        const [sx0, sy] = worldToScreen(guide.from, guide.pos, cam, vw, vh);
        const [sx1] = worldToScreen(guide.to, guide.pos, cam, vw, vh);
        g.moveTo(sx0, Math.round(sy) + 0.5);
        g.lineTo(sx1, Math.round(sy) + 0.5);
      }
      g.stroke();
    }
    g.restore();
  }
  if (marqueeRect) {
    const rx = Math.min(marqueeRect.x0, marqueeRect.x1);
    const ry = Math.min(marqueeRect.y0, marqueeRect.y1);
    const rw = Math.abs(marqueeRect.x1 - marqueeRect.x0);
    const rh = Math.abs(marqueeRect.y1 - marqueeRect.y0);
    g.save();
    g.fillStyle = pal.marqueeFill;
    g.fillRect(rx, ry, rw, rh);
    g.strokeStyle = pal.accent;
    g.lineWidth = 1;
    g.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
    g.restore();
  }
}









