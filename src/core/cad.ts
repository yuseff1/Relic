import type {
  CadArtifactMeta,
  CadArtifactRevision,
  CadLightingPreset,
  CadMaterialKind,
  CadNumberExpr,
  CadParamDef,
  CadPartOp,
  CadPresetId,
  CadRevisionDiff,
  CadTelemetry,
  ReferenceItem,
} from '../types/relic';

export interface CompiledCadPart {
  id: string;
  label: string;
  material: CadMaterialKind;
  color: string;
  /** Flat non-indexed vertex positions [x,y,z, ...] (length = triangleCount * 9) */
  positions: Float32Array;
  /** Flat outward face normals [nx,ny,nz, ...] (same length as positions) */
  normals: Float32Array;
  /** Flat UV coordinates [u,v, ...] for procedural stone/concrete textures */
  uvs: Float32Array;
  triangleCount: number;
  volume: number;
  bounds: {
    minX: number;
    minY: number;
    minZ: number;
    maxX: number;
    maxY: number;
    maxZ: number;
  };
}

export interface CompiledCadModel {
  parts: CompiledCadPart[];
  params: Record<string, number>;
  telemetry: CadTelemetry;
  center: [number, number, number];
  boundingRadius: number;
}

export const CAD_MATERIAL_PALETTE: Record<
  CadMaterialKind,
  { color: string; roughness: number; metalness: number; opacity?: number }
> = {
  sandstone: { color: '#b59d82', roughness: 0.88, metalness: 0.04 },
  limestone: { color: '#c8bcab', roughness: 0.82, metalness: 0.03 },
  concrete: { color: '#8f8b84', roughness: 0.86, metalness: 0.05 },
  basalt: { color: '#474542', roughness: 0.78, metalness: 0.1 },
  obsidian: { color: '#272625', roughness: 0.36, metalness: 0.28 },
  brass: { color: '#a88c5c', roughness: 0.28, metalness: 0.86 },
  clay: { color: '#d4cfc7', roughness: 0.9, metalness: 0.02 },
  glass: { color: '#c8d6df', roughness: 0.08, metalness: 0.06, opacity: 0.36 },
  timber: { color: '#8c6644', roughness: 0.76, metalness: 0.04 },
  terracotta: { color: '#a86548', roughness: 0.84, metalness: 0.03 },
  anodized: { color: '#3b3e42', roughness: 0.26, metalness: 0.88 },
};

const MAX_CAD_REVISIONS = 8;

/* -------------------------------------------------------------------------- */
/*  Safe zero-eval parametric expression evaluator                            */
/* -------------------------------------------------------------------------- */

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'op'; value: '+' | '-' | '*' | '/' }
  | { kind: 'fn'; value: 'min' | 'max' | 'abs' | 'floor' | 'ceil' | 'round' | 'sin' | 'cos' | 'tan' }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'comma' };

const ALLOWED_FNS = new Set(['min', 'max', 'abs', 'floor', 'ceil', 'round', 'sin', 'cos', 'tan']);

function tokenizeExpr(raw: string, vars: Record<string, number>): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = raw.trim();
  while (i < s.length) {
    const ch = s[i];
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let j = i;
      while (j < s.length && ((s[j] >= '0' && s[j] <= '9') || s[j] === '.')) j += 1;
      const n = Number(s.slice(i, j));
      tokens.push({ kind: 'num', value: Number.isFinite(n) ? n : 0 });
      i = j;
      continue;
    }
    if (ch === '$' || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const hasDollar = ch === '$';
      let j = hasDollar ? i + 1 : i;
      while (
        j < s.length &&
        ((s[j] >= 'a' && s[j] <= 'z') ||
          (s[j] >= 'A' && s[j] <= 'Z') ||
          (s[j] >= '0' && s[j] <= '9') ||
          s[j] === '_')
      ) {
        j += 1;
      }
      const name = s.slice(hasDollar ? i + 1 : i, j);
      if (!hasDollar && ALLOWED_FNS.has(name)) {
        tokens.push({ kind: 'fn', value: name as Extract<Token, { kind: 'fn' }>['value'] });
      } else {
        const val = vars[name];
        tokens.push({ kind: 'num', value: Number.isFinite(val) ? val : 0 });
      }
      i = j;
      continue;
    }
    // Skip unexpected punctuation safely
    i += 1;
  }
  return tokens;
}

export function evalCadExpr(expr: CadNumberExpr | undefined, vars: Record<string, number>, fallback = 0): number {
  if (expr === undefined || expr === null) return fallback;
  if (typeof expr === 'number') return Number.isFinite(expr) ? expr : fallback;
  const trimmed = expr.trim();
  if (!trimmed) return fallback;
  const direct = Number(trimmed);
  if (Number.isFinite(direct)) return direct;

  const tokens = tokenizeExpr(trimmed, vars);
  if (tokens.length === 0) return fallback;

  let pos = 0;

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (pos < tokens.length) {
      const t = tokens[pos];
      if (t.kind === 'op' && (t.value === '+' || t.value === '-')) {
        pos += 1;
        const right = parseMulDiv();
        left = t.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parseUnary();
    while (pos < tokens.length) {
      const t = tokens[pos];
      if (t.kind === 'op' && (t.value === '*' || t.value === '/')) {
        pos += 1;
        const right = parseUnary();
        left = t.value === '*' ? left * right : Math.abs(right) < 1e-6 ? 0 : left / right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): number => {
    const t = tokens[pos];
    if (t && t.kind === 'op' && (t.value === '+' || t.value === '-')) {
      pos += 1;
      const v = parseUnary();
      return t.value === '-' ? -v : v;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const t = tokens[pos];
    if (!t) return 0;
    if (t.kind === 'num') {
      pos += 1;
      return t.value;
    }
    if (t.kind === 'lparen') {
      pos += 1;
      const v = parseAddSub();
      if (tokens[pos]?.kind === 'rparen') pos += 1;
      return v;
    }
    if (t.kind === 'fn') {
      pos += 1;
      const args: number[] = [];
      if (tokens[pos]?.kind === 'lparen') {
        pos += 1;
        if (tokens[pos]?.kind !== 'rparen') {
          args.push(parseAddSub());
          while (tokens[pos]?.kind === 'comma') {
            pos += 1;
            args.push(parseAddSub());
          }
        }
        if (tokens[pos]?.kind === 'rparen') pos += 1;
      }
      const a = args[0] ?? 0;
      const b = args[1] ?? 0;
      switch (t.value) {
        case 'min':
          return Math.min(a, b);
        case 'max':
          return Math.max(a, b);
        case 'abs':
          return Math.abs(a);
        case 'floor':
          return Math.floor(a);
        case 'ceil':
          return Math.ceil(a);
        case 'round':
          return Math.round(a);
        case 'sin':
          return Math.sin((a * Math.PI) / 180);
        case 'cos':
          return Math.cos((a * Math.PI) / 180);
        case 'tan':
          return Math.tan((a * Math.PI) / 180);
      }
    }
    pos += 1;
    return 0;
  };

  const result = parseAddSub();
  return Number.isFinite(result) ? result : fallback;
}

/* -------------------------------------------------------------------------- */
/*  Watertight triangle mesh builder                                          */
/* -------------------------------------------------------------------------- */

type Vec3 = [number, number, number];

class MeshBuilder {
  private pos: number[] = [];
  private norm: number[] = [];
  private uv: number[] = [];
  private signedVolume6 = 0;

  pushTriangle(a: Vec3, b: Vec3, c: Vec3): void {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];

    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len;
    ny /= len;
    nz /= len;

    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);

    // Box-projected world-space UVs (meters / 4) for crisp procedural stone grain
    const projectUv = (p: Vec3): [number, number] => {
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);
      const az = Math.abs(nz);
      if (ay >= ax && ay >= az) return [p[0] * 0.14, p[2] * 0.14];
      if (ax >= ay && ax >= az) return [p[2] * 0.14, p[1] * 0.14];
      return [p[0] * 0.14, p[1] * 0.14];
    };
    const ua = projectUv(a);
    const ub = projectUv(b);
    const uc = projectUv(c);
    this.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);

    // Signed tetrahedron volume * 6 = a · (b × c)
    const bcx = b[1] * c[2] - b[2] * c[1];
    const bcy = b[2] * c[0] - b[0] * c[2];
    const bcz = b[0] * c[1] - b[1] * c[0];
    this.signedVolume6 += a[0] * bcx + a[1] * bcy + a[2] * bcz;
  }

  /** Push a counter-clockwise quad (v0, v1, v2, v3) viewed from outside */
  pushQuad(v0: Vec3, v1: Vec3, v2: Vec3, v3: Vec3): void {
    this.pushTriangle(v0, v1, v2);
    this.pushTriangle(v0, v2, v3);
  }

  /** Watertight tapered rectangular frustum seated on baseY */
  addFrustum(
    cx: number,
    baseY: number,
    cz: number,
    bw: number,
    bd: number,
    tw: number,
    td: number,
    h: number,
    rotYRad = 0,
  ): void {
    const safeH = Math.max(0.05, h);
    const bhw = Math.max(0.04, bw) * 0.5;
    const bhd = Math.max(0.04, bd) * 0.5;
    const thw = Math.max(0.02, tw) * 0.5;
    const thd = Math.max(0.02, td) * 0.5;

    const cos = Math.cos(rotYRad);
    const sin = Math.sin(rotYRad);
    const xf = (lx: number, ly: number, lz: number): Vec3 => [
      cx + lx * cos + lz * sin,
      baseY + ly,
      cz - lx * sin + lz * cos,
    ];

    // Bottom vertices (y = 0)
    const b0 = xf(-bhw, 0, bhd); // front-left
    const b1 = xf(bhw, 0, bhd); // front-right
    const b2 = xf(bhw, 0, -bhd); // back-right
    const b3 = xf(-bhw, 0, -bhd); // back-left

    // Top vertices (y = safeH)
    const t0 = xf(-thw, safeH, thd);
    const t1 = xf(thw, safeH, thd);
    const t2 = xf(thw, safeH, -thd);
    const t3 = xf(-thw, safeH, -thd);

    // Outward CCW faces
    this.pushQuad(b0, b1, t1, t0); // Front (+Z)
    this.pushQuad(b1, b2, t2, t1); // Right (+X)
    this.pushQuad(b2, b3, t3, t2); // Back (-Z)
    this.pushQuad(b3, b0, t0, t3); // Left (-X)
    this.pushQuad(t0, t1, t2, t3); // Top (+Y)
    this.pushQuad(b3, b2, b1, b0); // Bottom (-Y)
  }

  /** Watertight regular n-gon prism/cylinder seated on baseY */
  addPrism(
    cx: number,
    baseY: number,
    cz: number,
    rBottom: number,
    rTop: number,
    h: number,
    sides: number,
    rotYRad = 0,
  ): void {
    const n = Math.max(3, Math.min(48, Math.round(sides)));
    const safeH = Math.max(0.05, h);
    const rb = Math.max(0.04, rBottom);
    const rt = Math.max(0.02, rTop);

    const botRing: Vec3[] = [];
    const topRing: Vec3[] = [];
    for (let i = 0; i < n; i += 1) {
      const angle = rotYRad + (i / n) * Math.PI * 2;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      // Note: angle goes CCW in XZ viewed from +Y when using (cos, -sin)
      botRing.push([cx + rb * ca, baseY, cz - rb * sa]);
      topRing.push([cx + rt * ca, baseY + safeH, cz - rt * sa]);
    }

    const botCenter: Vec3 = [cx, baseY, cz];
    const topCenter: Vec3 = [cx, baseY + safeH, cz];

    for (let i = 0; i < n; i += 1) {
      const next = (i + 1) % n;
      // Side quad (CCW outward)
      this.pushQuad(botRing[i], botRing[next], topRing[next], topRing[i]);
      // Top cap (+Y)
      this.pushTriangle(topCenter, topRing[i], topRing[next]);
      // Bottom cap (-Y)
      this.pushTriangle(botCenter, botRing[next], botRing[i]);
    }
  }

  /** Watertight extruded 2D polygon in XZ plane (ear-clipped for concave architectural footprints) */
  addExtrude(
    cx: number,
    baseY: number,
    cz: number,
    rawPoly: Array<[number, number]>,
    h: number,
    topScale = 1,
    rotYRad = 0,
  ): void {
    if (rawPoly.length < 3) return;
    const safeH = Math.max(0.05, h);
    const scale = Math.max(0.12, Math.min(2.0, topScale));

    // Convert (x, z) to 2D plane (u = x, v = -z) where CCW maps to +Y outward normal
    let poly = rawPoly.slice(0, 48).map(([x, z]): [number, number] => [x, -z]);
    const area = polygonSignedArea2D(poly);
    if (Math.abs(area) < 1e-5) return;
    if (area < 0) poly = poly.slice().reverse();

    let centU = 0;
    let centV = 0;
    for (const [u, v] of poly) {
      centU += u;
      centV += v;
    }
    centU /= poly.length;
    centV /= poly.length;

    const cos = Math.cos(rotYRad);
    const sin = Math.sin(rotYRad);
    const xf = (lx: number, ly: number, lz: number): Vec3 => [
      cx + lx * cos + lz * sin,
      baseY + ly,
      cz - lx * sin + lz * cos,
    ];

    const bot: Vec3[] = poly.map(([u, v]) => xf(u, 0, -v));
    const top: Vec3[] = poly.map(([u, v]) =>
      xf(centU + (u - centU) * scale, safeH, -(centV + (v - centV) * scale)),
    );

    // Side walls (CCW outward)
    for (let i = 0; i < poly.length; i += 1) {
      const next = (i + 1) % poly.length;
      this.pushQuad(bot[i], bot[next], top[next], top[i]);
    }

    // Ear-clipped top (+Y) and bottom (-Y) caps
    const tris = earClip2D(poly);
    for (let i = 0; i < tris.length; i += 3) {
      const a = tris[i];
      const b = tris[i + 1];
      const c = tris[i + 2];
      this.pushTriangle(top[a], top[b], top[c]);
      this.pushTriangle(bot[a], bot[c], bot[b]);
    }
  }

  /** Watertight revolved lathe solid around local Y axis from [radius, localY] profile */
  addRevolve(
    cx: number,
    baseY: number,
    cz: number,
    rawProfile: Array<[number, number]>,
    segments = 24,
    rotYRad = 0,
  ): void {
    if (rawProfile.length < 2) return;
    const n = Math.max(8, Math.min(48, Math.round(segments)));
    const pts = rawProfile.slice(0, 32).map(([r, y]): [number, number] => [Math.max(0, r), y]);

    const rings: Vec3[][] = pts.map(([r, y]) => {
      const ring: Vec3[] = [];
      for (let i = 0; i < n; i += 1) {
        const a = rotYRad + (i / n) * Math.PI * 2;
        ring.push([cx + r * Math.cos(a), baseY + y, cz - r * Math.sin(a)]);
      }
      return ring;
    });

    for (let k = 0; k < pts.length - 1; k += 1) {
      const [r0, y0] = pts[k];
      const [r1, y1] = pts[k + 1];
      const ring0 = rings[k];
      const ring1 = rings[k + 1];
      if (r0 <= 1e-4 && r1 <= 1e-4) continue;
      if (r0 <= 1e-4) {
        const apex: Vec3 = [cx, baseY + y0, cz];
        for (let i = 0; i < n; i += 1) {
          const next = (i + 1) % n;
          this.pushTriangle(apex, ring1[next], ring1[i]);
        }
      } else if (r1 <= 1e-4) {
        const apex: Vec3 = [cx, baseY + y1, cz];
        for (let i = 0; i < n; i += 1) {
          const next = (i + 1) % n;
          this.pushTriangle(apex, ring0[i], ring0[next]);
        }
      } else {
        for (let i = 0; i < n; i += 1) {
          const next = (i + 1) % n;
          this.pushQuad(ring0[i], ring0[next], ring1[next], ring1[i]);
        }
      }
    }

    // Cap open bottom & top disks if radius > 0
    const [rFirst, yFirst] = pts[0];
    if (rFirst > 1e-4) {
      const botCenter: Vec3 = [cx, baseY + yFirst, cz];
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
        this.pushTriangle(botCenter, rings[0][next], rings[0][i]);
      }
    }
    const [rLast, yLast] = pts[pts.length - 1];
    if (rLast > 1e-4) {
      const topCenter: Vec3 = [cx, baseY + yLast, cz];
      const topRing = rings[rings.length - 1];
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
        this.pushTriangle(topCenter, topRing[i], topRing[next]);
      }
    }
  }

  /**
   * Watertight loft across 2+ elliptical/polygonal cross-sections stacked along Y.
   */
  addLoft(
    cx: number,
    baseY: number,
    cz: number,
    sections: ReadonlyArray<{ y: number; rx: number; rz: number; rotRad: number }>,
    segments: number,
    baseRotRad: number,
  ): void {
    if (sections.length < 2) return;
    const n = Math.max(4, Math.min(48, Math.round(segments)));
    const rings: Vec3[][] = [];

    for (const sec of sections) {
      const rx = Math.max(0.04, sec.rx);
      const rz = Math.max(0.04, sec.rz);
      const rot = baseRotRad + sec.rotRad;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const ring: Vec3[] = [];
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2;
        const lx = Math.cos(a) * rx;
        const lz = -Math.sin(a) * rz;
        ring.push([cx + lx * cos + lz * sin, baseY + sec.y, cz - lx * sin + lz * cos]);
      }
      rings.push(ring);
    }

    for (let s = 0; s < rings.length - 1; s += 1) {
      const r0 = rings[s];
      const r1 = rings[s + 1];
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
        this.pushQuad(r0[i], r0[next], r1[next], r1[i]);
      }
    }

    // Bottom cap
    const bCenter: Vec3 = [cx, baseY + sections[0].y, cz];
    const bRing = rings[0];
    for (let i = 0; i < n; i += 1) {
      const next = (i + 1) % n;
      this.pushTriangle(bCenter, bRing[next], bRing[i]);
    }
    // Top cap
    const tCenter: Vec3 = [cx, baseY + sections[sections.length - 1].y, cz];
    const tRing = rings[rings.length - 1];
    for (let i = 0; i < n; i += 1) {
      const next = (i + 1) % n;
      this.pushTriangle(tCenter, tRing[i], tRing[next]);
    }
  }

  /**
   * Sweeps a regular N-gon structural profile along a 3D polyline path.
   */
  addSweep(
    cx: number,
    baseY: number,
    cz: number,
    path: ReadonlyArray<Vec3>,
    radius: number,
    sides: number,
    rotRad: number,
  ): void {
    if (path.length < 2) return;
    const n = Math.max(4, Math.min(24, Math.round(sides)));
    const r = Math.max(0.05, radius);
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    const pts: Vec3[] = path.map(([x, y, z]) => [
      cx + x * cos + z * sin,
      baseY + y,
      cz - x * sin + z * cos,
    ]);

    const rings: Vec3[][] = [];
    for (let k = 0; k < pts.length; k += 1) {
      const prev = pts[Math.max(0, k - 1)];
      const next = pts[Math.min(pts.length - 1, k + 1)];
      let tx = next[0] - prev[0];
      let ty = next[1] - prev[1];
      let tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;

      // Robust perpendicular frame
      const up: Vec3 = Math.abs(ty) > 0.92 ? [1, 0, 0] : [0, 1, 0];
      let nx = ty * up[2] - tz * up[1];
      let ny = tz * up[0] - tx * up[2];
      let nz = tx * up[1] - ty * up[0];
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const bx = ty * nz - tz * ny;
      const by = tz * nx - tx * nz;
      const bz = tx * ny - ty * nx;

      const ring: Vec3[] = [];
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        ring.push([
          pts[k][0] + nx * ca + bx * sa,
          pts[k][1] + ny * ca + by * sa,
          pts[k][2] + nz * ca + bz * sa,
        ]);
      }
      rings.push(ring);
    }

    for (let k = 0; k < rings.length - 1; k += 1) {
      const r0 = rings[k];
      const r1 = rings[k + 1];
      for (let i = 0; i < n; i += 1) {
        const next = (i + 1) % n;
        this.pushQuad(r0[i], r0[next], r1[next], r1[i]);
      }
    }
    // End caps
    for (let i = 0; i < n; i += 1) {
      const next = (i + 1) % n;
      this.pushTriangle(pts[0], rings[0][next], rings[0][i]);
      this.pushTriangle(pts[pts.length - 1], rings[rings.length - 1][i], rings[rings.length - 1][next]);
    }
  }

  /**
   * Vaulted architectural hemisphere / dome with optional crown oculus opening.
   */
  addDome(
    cx: number,
    baseY: number,
    cz: number,
    radius: number,
    height: number,
    oculusRadius: number,
    segments: number,
    rings: number,
    rotRad: number,
  ): void {
    const r = Math.max(0.4, radius);
    const h = Math.max(0.3, height);
    const oculus = Math.max(0, Math.min(r * 0.65, oculusRadius));
    const nRings = Math.max(4, Math.min(18, Math.round(rings)));
    const profile: Array<[number, number]> = [];
    const maxAngle = oculus > 0.05 ? Math.acos(Math.min(0.98, oculus / r)) : Math.PI * 0.5;
    for (let i = 0; i <= nRings; i += 1) {
      const theta = (i / nRings) * maxAngle;
      profile.push([Math.max(0, Math.cos(theta) * r), Math.sin(theta) * h]);
    }
    this.addRevolve(cx, baseY, cz, profile, segments, rotRad);
  }

  /**
   * Duplicates all geometry emitted so far mirrored across X, Z, or both axes,
   * reversing triangle winding on odd reflections so normals stay outward.
   */
  applyMirror(mode: 'x' | 'z' | 'xz'): void {
    const srcPos = this.pos.slice();
    const reflect = (mx: number, mz: number) => {
      const flip = mx * mz < 0;
      for (let i = 0; i < srcPos.length; i += 9) {
        const a: Vec3 = [srcPos[i] * mx, srcPos[i + 1], srcPos[i + 2] * mz];
        const b: Vec3 = [srcPos[i + 3] * mx, srcPos[i + 4], srcPos[i + 5] * mz];
        const c: Vec3 = [srcPos[i + 6] * mx, srcPos[i + 7], srcPos[i + 8] * mz];
        if (flip) this.pushTriangle(a, c, b);
        else this.pushTriangle(a, b, c);
      }
    };
    if (mode === 'x' || mode === 'xz') reflect(-1, 1);
    if (mode === 'z' || mode === 'xz') reflect(1, -1);
    if (mode === 'xz') reflect(-1, -1);
  }

  finish(id: string, label: string, material: CadMaterialKind, color: string): CompiledCadPart {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < this.pos.length; i += 3) {
      const x = this.pos[i];
      const y = this.pos[i + 1];
      const z = this.pos[i + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    if (!Number.isFinite(minX)) {
      minX = minY = minZ = maxX = maxY = maxZ = 0;
    }

    return {
      id,
      label,
      material,
      color,
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.norm),
      uvs: new Float32Array(this.uv),
      triangleCount: this.pos.length / 9,
      volume: Math.abs(this.signedVolume6) / 6,
      bounds: { minX, minY, minZ, maxX, maxY, maxZ },
    };
  }
}

function polygonSignedArea2D(pts: ReadonlyArray<[number, number]>): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

function pointInTri2D(
  p: [number, number],
  a: [number, number],
  b: [number, number],
  c: [number, number],
): boolean {
  const cross = (u: [number, number], v: [number, number], w: [number, number]) =>
    (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  const c1 = cross(a, b, p);
  const c2 = cross(b, c, p);
  const c3 = cross(c, a, p);
  return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
}

function earClip2D(pts: ReadonlyArray<[number, number]>): number[] {
  const idx = pts.map((_, i) => i);
  const out: number[] = [];
  let guard = pts.length * pts.length + 16;
  while (idx.length > 3 && guard > 0) {
    guard -= 1;
    let clipped = false;
    for (let i = 0; i < idx.length; i += 1) {
      const iPrev = idx[(i - 1 + idx.length) % idx.length];
      const iCur = idx[i];
      const iNext = idx[(i + 1) % idx.length];
      const a = pts[iPrev];
      const b = pts[iCur];
      const c = pts[iNext];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross <= 1e-6) continue;
      let contains = false;
      for (let j = 0; j < idx.length; j += 1) {
        const testIdx = idx[j];
        if (testIdx === iPrev || testIdx === iCur || testIdx === iNext) continue;
        if (pointInTri2D(pts[testIdx], a, b, c)) {
          contains = true;
          break;
        }
      }
      if (!contains) {
        out.push(iPrev, iCur, iNext);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) {
    out.push(idx[0], idx[1], idx[2]);
  }
  return out;
}

function resolveBatterTop(bottom: number, height: number, batterDeg: number): number {
  const clamped = Math.max(-20, Math.min(42, batterDeg));
  const inset = Math.tan((clamped * Math.PI) / 180) * height * 2;
  return Math.max(bottom * 0.48, bottom - inset);
}

/* -------------------------------------------------------------------------- */
/*  Parametric Model Evaluator                                                */
/* -------------------------------------------------------------------------- */

export function evaluateCadModel(
  spec: Pick<CadArtifactMeta, 'params' | 'parts'>,
  paramOverrides?: Record<string, number>,
): CompiledCadModel {
  const vars: Record<string, number> = {};
  for (const p of spec.params ?? []) {
    const raw = paramOverrides && p.id in paramOverrides ? paramOverrides[p.id] : p.value;
    const clamped = Math.max(p.min, Math.min(p.max, Number.isFinite(raw) ? raw : p.value));
    vars[p.id] = clamped;
  }

  const compiledParts: CompiledCadPart[] = [];

  for (const part of spec.parts ?? []) {
    const builder = new MeshBuilder();
    const px = evalCadExpr(part.pos?.[0], vars, 0);
    const py = evalCadExpr(part.pos?.[1], vars, 0);
    const pz = evalCadExpr(part.pos?.[2], vars, 0);
    const rotRad = (evalCadExpr(part.rotY, vars, 0) * Math.PI) / 180;
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    const localToWorld = (lx: number, lz: number): [number, number] => [
      px + lx * cos + lz * sin,
      pz - lx * sin + lz * cos,
    ];

    switch (part.op) {
      case 'box': {
        const w = Math.max(0.08, evalCadExpr(part.size[0], vars, 2));
        const h = Math.max(0.08, evalCadExpr(part.size[1], vars, 2));
        const d = Math.max(0.08, evalCadExpr(part.size[2], vars, 2));
        builder.addFrustum(px, py, pz, w, d, w, d, h, rotRad);
        break;
      }

      case 'frustum': {
        const bw = Math.max(0.1, evalCadExpr(part.bottom[0], vars, 4));
        const bd = Math.max(0.1, evalCadExpr(part.bottom[1], vars, 4));
        const h = Math.max(0.1, evalCadExpr(part.height, vars, 4));
        let tw: number;
        let td: number;
        if (part.top) {
          tw = Math.max(0.05, evalCadExpr(part.top[0], vars, bw * 0.7));
          td = Math.max(0.05, evalCadExpr(part.top[1], vars, bd * 0.7));
        } else {
          const batter = evalCadExpr(part.batterDeg, vars, 14);
          tw = resolveBatterTop(bw, h, batter);
          td = resolveBatterTop(bd, h, batter);
        }
        builder.addFrustum(px, py, pz, bw, bd, tw, td, h, rotRad);
        break;
      }

      case 'cylinder': {
        const rb = Math.max(0.06, evalCadExpr(part.radiusBottom, vars, 1));
        const rt =
          part.radiusTop !== undefined
            ? Math.max(0.04, evalCadExpr(part.radiusTop, vars, rb))
            : rb;
        const h = Math.max(0.1, evalCadExpr(part.height, vars, 3));
        const segs = Math.max(8, Math.min(36, Math.round(part.segments ?? 20)));
        builder.addPrism(px, py, pz, rb, rt, h, segs, rotRad);
        break;
      }

      case 'prism': {
        const rb = Math.max(0.06, evalCadExpr(part.radiusBottom, vars, 2));
        const rt =
          part.radiusTop !== undefined
            ? Math.max(0.04, evalCadExpr(part.radiusTop, vars, rb))
            : rb;
        const h = Math.max(0.1, evalCadExpr(part.height, vars, 3));
        builder.addPrism(px, py, pz, rb, rt, h, part.sides, rotRad);
        break;
      }

      case 'arch': {
        const width = Math.max(1.2, evalCadExpr(part.width, vars, 8));
        const height = Math.max(1.2, evalCadExpr(part.height, vars, 7));
        const depth = Math.max(0.4, evalCadExpr(part.depth, vars, 3));
        const openW = Math.max(0.5, Math.min(width * 0.72, evalCadExpr(part.openingWidth, vars, width * 0.44)));
        const openH = Math.max(0.6, Math.min(height * 0.78, evalCadExpr(part.openingHeight, vars, height * 0.65)));
        const batter = evalCadExpr(part.batterDeg, vars, 10);

        const pierW = (width - openW) * 0.5;
        const lintelH = Math.max(0.4, height - openH);
        const pierOffset = (openW + pierW) * 0.5;

        const [lx, lz] = localToWorld(-pierOffset, 0);
        const [rx, rz] = localToWorld(pierOffset, 0);
        const topDepth = resolveBatterTop(depth, openH, batter * 0.6);

        // Left & right monolithic jamb piers
        builder.addFrustum(lx, py, lz, pierW, depth, pierW * 0.92, topDepth, openH, rotRad);
        builder.addFrustum(rx, py, rz, pierW, depth, pierW * 0.92, topDepth, openH, rotRad);

        // Heavy brutalist lintel spanning across piers
        const lintelTopW = resolveBatterTop(width, lintelH, batter);
        const lintelTopD = resolveBatterTop(topDepth, lintelH, batter * 0.6);
        builder.addFrustum(px, py + openH, pz, width, topDepth, lintelTopW, lintelTopD, lintelH, rotRad);
        break;
      }

      case 'steps': {
        const width = Math.max(0.8, evalCadExpr(part.width, vars, 6));
        const height = Math.max(0.3, evalCadExpr(part.height, vars, 2));
        const depth = Math.max(0.8, evalCadExpr(part.depth, vars, 5));
        const count = Math.max(2, Math.min(18, Math.round(evalCadExpr(part.count, vars, 6))));
        const dir = part.direction ?? '+z';

        const stepH = height / count;
        const stepRun = depth / count;

        for (let i = 0; i < count; i += 1) {
          const riserH = stepH * (i + 1);
          // Steps rise toward the building (-z when descending toward +z)
          const offsetFromCenter = -depth * 0.5 + stepRun * (count - 1 - i) + stepRun * 0.5;
          let lx = 0;
          let lz = 0;
          let sw = width;
          let sd = stepRun;
          if (dir === '+z') {
            lz = -offsetFromCenter;
          } else if (dir === '-z') {
            lz = offsetFromCenter;
          } else if (dir === '+x') {
            lx = -offsetFromCenter;
            sw = stepRun;
            sd = width;
          } else {
            lx = offsetFromCenter;
            sw = stepRun;
            sd = width;
          }
          const [wx, wz] = localToWorld(lx, lz);
          builder.addFrustum(wx, py, wz, sw, sd, sw, sd, riserH, rotRad);
        }
        break;
      }

      case 'rib-array': {
        const count = Math.max(2, Math.min(24, Math.round(evalCadExpr(part.count, vars, 6))));
        const span = Math.max(1, evalCadExpr(part.span, vars, 14));
        const rw = Math.max(0.12, evalCadExpr(part.size[0], vars, 0.7));
        const rh = Math.max(0.2, evalCadExpr(part.size[1], vars, 6));
        const rd = Math.max(0.12, evalCadExpr(part.size[2], vars, 1.2));
        const batter = evalCadExpr(part.batterDeg, vars, 8);
        const tw = resolveBatterTop(rw, rh, batter * 0.5);
        const td = resolveBatterTop(rd, rh, batter);

        for (let i = 0; i < count; i += 1) {
          const t = count === 1 ? 0 : i / (count - 1) - 0.5;
          const offset = t * span;
          const lx = part.axis === 'x' ? offset : 0;
          const lz = part.axis === 'z' ? offset : 0;
          const [wx, wz] = localToWorld(lx, lz);
          builder.addFrustum(wx, py, wz, rw, rd, tw, td, rh, rotRad);
        }
        break;
      }

      case 'ring-array': {
        const count = Math.max(3, Math.min(24, Math.round(evalCadExpr(part.count, vars, 8))));
        const radius = Math.max(0.6, evalCadExpr(part.radius, vars, 8));
        const rw = Math.max(0.12, evalCadExpr(part.size[0], vars, 1));
        const rh = Math.max(0.2, evalCadExpr(part.size[1], vars, 5));
        const rd = Math.max(0.12, evalCadExpr(part.size[2], vars, 1));

        for (let i = 0; i < count; i += 1) {
          const a = rotRad + (i / count) * Math.PI * 2;
          const wx = px + Math.cos(a) * radius;
          const wz = pz - Math.sin(a) * radius;
          builder.addFrustum(wx, py, wz, rw, rd, rw * 0.85, rd * 0.85, rh, a);
        }
        break;
      }

      case 'extrude': {
        const height = Math.max(0.1, evalCadExpr(part.height, vars, 3));
        const topScale = evalCadExpr(part.topScale, vars, 1);
        const poly = (part.profile ?? [])
          .filter((pair) => Array.isArray(pair) && pair.length >= 2)
          .map(([ux, uz]): [number, number] => [evalCadExpr(ux, vars, 0), evalCadExpr(uz, vars, 0)]);
        builder.addExtrude(px, py, pz, poly, height, topScale, rotRad);
        break;
      }

      case 'revolve': {
        const segs = Math.max(8, Math.min(48, Math.round(part.segments ?? 24)));
        const prof = (part.profile ?? [])
          .filter((pair) => Array.isArray(pair) && pair.length >= 2)
          .map(([r, ly]): [number, number] => [evalCadExpr(r, vars, 0), evalCadExpr(ly, vars, 0)]);
        builder.addRevolve(px, py, pz, prof, segs, rotRad);
        break;
      }

      case 'cutout': {
        const w = Math.max(1.0, evalCadExpr(part.width, vars, 10));
        const h = Math.max(1.0, evalCadExpr(part.height, vars, 5));
        const d = Math.max(0.16, evalCadExpr(part.depth, vars, 1.0));
        const cols = Math.max(1, Math.min(8, Math.round(evalCadExpr(part.cols, vars, 2))));
        const rows = Math.max(1, Math.min(4, Math.round(evalCadExpr(part.rows, vars, 1))));
        const frame = Math.max(
          0.12,
          Math.min(w / (cols * 2 + 2), h / (rows * 2 + 2), evalCadExpr(part.frame, vars, 0.75)),
        );
        const sill = Math.max(
          frame,
          Math.min(h * 0.45, evalCadExpr(part.sillHeight, vars, frame)),
        );
        const topBeam = frame;
        const innerH = Math.max(0.2, h - sill - topBeam);
        const innerW = Math.max(0.2, w - frame * 2);
        const cellW = Math.max(0.18, (innerW - frame * (cols - 1)) / cols);
        const cellH = Math.max(0.18, (innerH - frame * (rows - 1)) / rows);

        // Bottom sill beam
        const [bx, bz] = localToWorld(0, 0);
        builder.addFrustum(bx, py, bz, w, d, w, d, sill, rotRad);
        // Top lintel beam
        builder.addFrustum(bx, py + h - topBeam, bz, w, d, w, d, topBeam, rotRad);

        // Horizontal spandrel bars between rows
        for (let r = 1; r < rows; r += 1) {
          const barY = py + sill + r * cellH + (r - 1) * frame;
          builder.addFrustum(bx, barY, bz, w, d, w, d, frame, rotRad);
        }

        // Outer jamb piers & vertical mullions per row band
        for (let r = 0; r < rows; r += 1) {
          const bandY = py + sill + r * (cellH + frame);
          for (let c = 0; c <= cols; c += 1) {
            const lx = -w * 0.5 + frame * 0.5 + c * (cellW + frame);
            const [mx, mz] = localToWorld(lx, 0);
            builder.addFrustum(mx, bandY, mz, frame, d, frame, d, cellH, rotRad);
          }
        }
        break;
      }

      case 'loft': {
        const segs = Math.max(4, Math.min(48, Math.round(part.segments ?? 16)));
        const secs = (part.sections ?? []).map((sec) => ({
          y: evalCadExpr(sec.y, vars, 0),
          rx: Math.max(0.05, evalCadExpr(sec.rx, vars, 3)),
          rz: Math.max(0.05, evalCadExpr(sec.rz, vars, 3)),
          rotRad: (evalCadExpr(sec.rotY, vars, 0) * Math.PI) / 180,
        }));
        builder.addLoft(px, py, pz, secs, segs, rotRad);
        break;
      }

      case 'sweep': {
        const radius = Math.max(0.05, evalCadExpr(part.radius, vars, 0.45));
        const sides = Math.max(4, Math.min(20, Math.round(part.sides ?? 8)));
        const pathPts: Array<[number, number, number]> = (part.path ?? [])
          .filter((pt) => Array.isArray(pt) && pt.length >= 3)
          .map(([x, y, z]) => [evalCadExpr(x, vars, 0), evalCadExpr(y, vars, 0), evalCadExpr(z, vars, 0)]);
        builder.addSweep(px, py, pz, pathPts, radius, sides, rotRad);
        break;
      }

      case 'dome': {
        const radius = Math.max(0.4, evalCadExpr(part.radius, vars, 6));
        const height = Math.max(0.3, evalCadExpr(part.height, vars, radius * 0.72));
        const oculus = Math.max(0, evalCadExpr(part.oculusRadius, vars, 0));
        const segs = Math.max(8, Math.min(48, Math.round(part.segments ?? 24)));
        const rings = Math.max(4, Math.min(18, Math.round(part.rings ?? 10)));
        builder.addDome(px, py, pz, radius, height, oculus, segs, rings, rotRad);
        break;
      }
    }

    if (part.mirror === 'x' || part.mirror === 'z' || part.mirror === 'xz') {
      builder.applyMirror(part.mirror);
    }

    const matDef = CAD_MATERIAL_PALETTE[part.material] ?? CAD_MATERIAL_PALETTE.sandstone;
    const compiled = builder.finish(
      part.id,
      part.label ?? part.id.replace(/_/g, ' '),
      part.material,
      part.color ?? matDef.color,
    );
    if (compiled.triangleCount > 0) {
      compiledParts.push(compiled);
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let totalTris = 0;
  let totalVol = 0;

  for (const cp of compiledParts) {
    totalTris += cp.triangleCount;
    totalVol += cp.volume;
    if (cp.bounds.minX < minX) minX = cp.bounds.minX;
    if (cp.bounds.minY < minY) minY = cp.bounds.minY;
    if (cp.bounds.minZ < minZ) minZ = cp.bounds.minZ;
    if (cp.bounds.maxX > maxX) maxX = cp.bounds.maxX;
    if (cp.bounds.maxY > maxY) maxY = cp.bounds.maxY;
    if (cp.bounds.maxZ > maxZ) maxZ = cp.bounds.maxZ;
  }

  if (!Number.isFinite(minX)) {
    minX = minY = minZ = 0;
    maxX = maxY = maxZ = 1;
  }

  const width = Math.max(0, Number((maxX - minX).toFixed(2)));
  const height = Math.max(0, Number((maxY - minY).toFixed(2)));
  const depth = Math.max(0, Number((maxZ - minZ).toFixed(2)));
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const boundingRadius = Math.max(1, Math.hypot(width, height, depth) * 0.5);

  return {
    parts: compiledParts,
    params: vars,
    center: [cx, cy, cz],
    boundingRadius,
    telemetry: {
      bounds: { width, height, depth },
      partCount: compiledParts.length,
      triangleCount: totalTris,
      estimatedVolume: Number(totalVol.toFixed(1)),
      watertight: compiledParts.length > 0 && totalVol > 0,
      partIds: compiledParts.map((p) => p.id),
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  Pure ASCII STL & Grouped OBJ Exporters                                    */
/* -------------------------------------------------------------------------- */

export function exportCadToStl(compiled: CompiledCadModel, solidName = 'relic_cad_model'): string {
  const safeName = solidName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'relic_cad_model';
  const lines: string[] = [`solid ${safeName}`];
  const fmt = (n: number) => (Math.abs(n) < 1e-6 ? '0' : n.toFixed(5));

  for (const part of compiled.parts) {
    const p = part.positions;
    const n = part.normals;
    for (let i = 0; i < p.length; i += 9) {
      lines.push(`  facet normal ${fmt(n[i])} ${fmt(n[i + 1])} ${fmt(n[i + 2])}`);
      lines.push('    outer loop');
      lines.push(`      vertex ${fmt(p[i])} ${fmt(p[i + 1])} ${fmt(p[i + 2])}`);
      lines.push(`      vertex ${fmt(p[i + 3])} ${fmt(p[i + 4])} ${fmt(p[i + 5])}`);
      lines.push(`      vertex ${fmt(p[i + 6])} ${fmt(p[i + 7])} ${fmt(p[i + 8])}`);
      lines.push('    endloop');
      lines.push('  endfacet');
    }
  }
  lines.push(`endsolid ${safeName}`);
  return lines.join('\n');
}

export function exportCadToObj(compiled: CompiledCadModel, modelName = 'Relic 3D CAD'): string {
  const lines: string[] = [
    `# Exported by Relic Parametric 3D CAD — ${modelName}`,
    `# Bounds: ${compiled.telemetry.bounds.width}m x ${compiled.telemetry.bounds.height}m x ${compiled.telemetry.bounds.depth}m`,
    `# Parts: ${compiled.telemetry.partCount} | Triangles: ${compiled.telemetry.triangleCount}`,
    '',
  ];
  const fmt = (n: number) => (Math.abs(n) < 1e-6 ? '0' : n.toFixed(5));
  let vOffset = 1;

  for (const part of compiled.parts) {
    const safeId = part.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    lines.push(`o ${safeId}`);
    lines.push(`usemtl ${part.material}`);
    const p = part.positions;
    const n = part.normals;
    const count = p.length / 3;
    for (let i = 0; i < p.length; i += 3) {
      lines.push(`v ${fmt(p[i])} ${fmt(p[i + 1])} ${fmt(p[i + 2])}`);
    }
    for (let i = 0; i < n.length; i += 9) {
      lines.push(`vn ${fmt(n[i])} ${fmt(n[i + 1])} ${fmt(n[i + 2])}`);
    }
    const triCount = count / 3;
    const vnStart = (vOffset - 1) / 3 + 1;
    for (let t = 0; t < triCount; t += 1) {
      const a = vOffset + t * 3;
      const b = a + 1;
      const c = a + 2;
      const vn = vnStart + t;
      lines.push(`f ${a}//${vn} ${b}//${vn} ${c}//${vn}`);
    }
    vOffset += count;
    lines.push('');
  }

  return lines.join('\n');
}

export function exportCadToMtl(compiled: CompiledCadModel): string {
  const seen = new Set<string>();
  const lines: string[] = ['# Relic 3D CAD Material Library (MTL)', ''];
  const hexToRgb = (hex: string): [string, string, string] => {
    const clean = hex.replace('#', '').trim();
    const n = parseInt(clean.length === 6 ? clean : 'b59d82', 16);
    return [(((n >> 16) & 255) / 255).toFixed(4), (((n >> 8) & 255) / 255).toFixed(4), ((n & 255) / 255).toFixed(4)];
  };
  for (const part of compiled.parts) {
    if (seen.has(part.material)) continue;
    seen.add(part.material);
    const entry = CAD_MATERIAL_PALETTE[part.material] ?? CAD_MATERIAL_PALETTE.sandstone;
    const [r, g, b] = hexToRgb(part.color || entry.color);
    const ns = Math.round((1 - entry.roughness) * 220 + 8);
    lines.push(`newmtl ${part.material}`);
    lines.push(`Kd ${r} ${g} ${b}`);
    lines.push(`Ks ${(0.12 + entry.metalness * 0.72).toFixed(3)} ${(0.12 + entry.metalness * 0.72).toFixed(3)} ${(0.12 + entry.metalness * 0.72).toFixed(3)}`);
    lines.push(`Ns ${ns}`);
    if (entry.opacity && entry.opacity < 1) {
      lines.push(`d ${entry.opacity.toFixed(2)}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/*  Revision & Parameter State Helpers                                        */
/* -------------------------------------------------------------------------- */

export function initCadArtifactMeta(
  meta: Omit<CadArtifactMeta, 'telemetry' | 'revisions' | 'activeVersion'> & {
    revisions?: CadArtifactRevision[];
    activeVersion?: number;
  },
  now = Date.now(),
): CadArtifactMeta {
  const compiled = evaluateCadModel({ params: meta.params, parts: meta.parts });
  const revisions: CadArtifactRevision[] =
    meta.revisions && meta.revisions.length > 0
      ? meta.revisions
      : [
          {
            id: `cad-rev-1-${now}`,
            version: 1,
            label: 'Initial monolith',
            params: meta.params.map((p) => ({ ...p })),
            parts: meta.parts.map((p) => ({ ...p })),
            lightingPreset: meta.lightingPreset ?? 'arrakis',
            author: meta.agentName ?? 'agent',
            createdAt: now,
          },
        ];

  return {
    ...meta,
    lightingPreset: meta.lightingPreset ?? 'arrakis',
    sectionRatio: meta.sectionRatio ?? 0.56,
    activeVersion: meta.activeVersion ?? revisions[revisions.length - 1].version,
    revisions,
    telemetry: compiled.telemetry,
  };
}

export function appendCadRevision(
  current: CadArtifactMeta,
  next: {
    params?: CadParamDef[];
    parts?: CadPartOp[];
    lightingPreset?: CadLightingPreset;
    label?: string;
    author?: string;
  },
  now = Date.now(),
): CadArtifactMeta {
  const existingRevs = current.revisions ?? initCadArtifactMeta(current, now).revisions!;
  const maxVersion = existingRevs.reduce((acc, r) => Math.max(acc, r.version), 0);
  const nextVersion = maxVersion + 1;
  const params = (next.params ?? current.params).map((p) => ({ ...p }));
  const parts = (next.parts ?? current.parts).map((p) => ({ ...p }));
  const lightingPreset = next.lightingPreset ?? current.lightingPreset ?? 'arrakis';
  const compiled = evaluateCadModel({ params, parts });

  const rev: CadArtifactRevision = {
    id: `cad-rev-${nextVersion}-${now}`,
    version: nextVersion,
    label: next.label ?? `Revision ${nextVersion}`,
    params,
    parts,
    lightingPreset,
    author: next.author ?? current.agentName ?? 'agent',
    createdAt: now,
  };

  return {
    ...current,
    params,
    parts,
    lightingPreset,
    activeVersion: nextVersion,
    revisions: [...existingRevs, rev].slice(-MAX_CAD_REVISIONS),
    telemetry: compiled.telemetry,
  };
}

export function switchCadVersion(current: CadArtifactMeta, version: number): CadArtifactMeta {
  const rev = current.revisions?.find((r) => r.version === version);
  if (!rev) return current;
  const compiled = evaluateCadModel({ params: rev.params, parts: rev.parts });
  return {
    ...current,
    params: rev.params.map((p) => ({ ...p })),
    parts: rev.parts.map((p) => ({ ...p })),
    lightingPreset: rev.lightingPreset ?? current.lightingPreset ?? 'arrakis',
    activeVersion: rev.version,
    telemetry: compiled.telemetry,
  };
}

export function updateCadParamValues(
  current: CadArtifactMeta,
  updates: Record<string, number>,
): CadArtifactMeta {
  const params = current.params.map((p) => {
    if (!(p.id in updates)) return p;
    const raw = updates[p.id];
    const clamped = Math.max(p.min, Math.min(p.max, Number.isFinite(raw) ? raw : p.value));
    return { ...p, value: clamped };
  });
  const compiled = evaluateCadModel({ params, parts: current.parts });
  const activeVersion = current.activeVersion ?? 1;
  const revisions = current.revisions?.map((r) =>
    r.version === activeVersion ? { ...r, params: params.map((p) => ({ ...p })) } : r,
  );
  return {
    ...current,
    params,
    revisions,
    telemetry: compiled.telemetry,
  };
}

/* -------------------------------------------------------------------------- */
/*  Built-in Dune / Arrakis Brutalist Monolith Parametric Presets             */
/* -------------------------------------------------------------------------- */

export function createArrakisCitadelSpec(now = Date.now()): CadArtifactMeta {
  const baseParams: CadParamDef[] = [
    { id: 'batterDeg', label: 'Wall batter', value: 16, min: 4, max: 30, step: 1, unit: '°' },
    { id: 'bastionH', label: 'Bastion height', value: 14, min: 8, max: 24, step: 0.5, unit: 'm' },
    { id: 'crownH', label: 'Ziggurat crown', value: 6.5, min: 2, max: 14, step: 0.5, unit: 'm' },
    { id: 'slitCount', label: 'Wind-slit ribs', value: 7, min: 3, max: 13, step: 2, unit: '' },
    { id: 'portalW', label: 'Portal span', value: 6.2, min: 3.5, max: 10, step: 0.2, unit: 'm' },
  ];

  const v1Parts: CadPartOp[] = [
    {
      id: 'desert_plinth_base',
      label: 'Stepped foundation plinth',
      op: 'frustum',
      material: 'basalt',
      pos: [0, 0, 0],
      bottom: [30, 26],
      height: 1.8,
      batterDeg: 22,
    },
    {
      id: 'terrace_deck',
      label: 'Upper courtyard terrace',
      op: 'frustum',
      material: 'concrete',
      pos: [0, 1.8, -0.5],
      bottom: [25, 21],
      height: 1.2,
      batterDeg: 14,
    },
    {
      id: 'citadel_main_bastion',
      label: 'Primary battered citadel mass',
      op: 'frustum',
      material: 'sandstone',
      pos: [0, 3.0, -1.6],
      bottom: [20, 16],
      height: '$bastionH',
      batterDeg: '$batterDeg',
    },
    {
      id: 'west_flank_buttress',
      label: 'West monolithic wing',
      op: 'frustum',
      material: 'limestone',
      pos: [-10.2, 1.8, 1.4],
      bottom: [6.2, 10.5],
      height: '$bastionH * 0.64',
      batterDeg: '$batterDeg + 4',
    },
    {
      id: 'east_flank_buttress',
      label: 'East monolithic wing',
      op: 'frustum',
      material: 'limestone',
      pos: [10.2, 1.8, 1.4],
      bottom: [6.2, 10.5],
      height: '$bastionH * 0.64',
      batterDeg: '$batterDeg + 4',
    },
    {
      id: 'main_gate_portal',
      label: 'Recessed monumental gateway',
      op: 'arch',
      material: 'basalt',
      pos: [0, 3.0, 6.2],
      width: '$portalW + 4.4',
      height: '$bastionH * 0.62',
      depth: 3.4,
      openingWidth: '$portalW',
      openingHeight: '$bastionH * 0.44',
      batterDeg: '$batterDeg * 0.7',
    },
    {
      id: 'portal_inner_threshold',
      label: 'Inner shadow sanctuary backing',
      op: 'box',
      material: 'obsidian',
      pos: [0, 3.0, 4.4],
      size: ['$portalW + 0.6', '$bastionH * 0.45', 0.9],
    },
    {
      id: 'ceremonial_stairway',
      label: 'Ceremonial approach stair',
      op: 'steps',
      material: 'limestone',
      pos: [0, 0, 10.2],
      width: '$portalW + 1.8',
      height: 3.0,
      depth: 5.8,
      count: 9,
      direction: '+z',
    },
    {
      id: 'front_wind_slit_ribs',
      label: 'Front thermal wind-slit fins',
      op: 'rib-array',
      material: 'sandstone',
      axis: 'x',
      pos: [0, '3.0 + $bastionH * 0.48', 'max(1.8, 5.4 - $bastionH * tan($batterDeg) * 0.48)'],
      count: '$slitCount',
      span: 'max(7.2, min(11.4, 15.2 - $bastionH * tan($batterDeg) * 0.8))',
      size: [0.62, '$bastionH * 0.40', 1.4],
      batterDeg: '$batterDeg',
    },
    {
      id: 'west_colonnade_fins',
      label: 'West wind-break buttress fins',
      op: 'rib-array',
      material: 'concrete',
      axis: 'z',
      pos: [-12.6, 1.8, -1.5],
      count: 5,
      span: 11.5,
      size: [1.3, '$bastionH * 0.48', 0.85],
      batterDeg: 10,
    },
    {
      id: 'east_colonnade_fins',
      label: 'East wind-break buttress fins',
      op: 'rib-array',
      material: 'concrete',
      axis: 'z',
      pos: [12.6, 1.8, -1.5],
      count: 5,
      span: 11.5,
      size: [1.3, '$bastionH * 0.48', 0.85],
      batterDeg: 10,
    },
    {
      id: 'ziggurat_crown_tier',
      label: 'Stepped ziggurat crown',
      op: 'frustum',
      material: 'limestone',
      pos: [0, '3.0 + $bastionH', -1.6],
      bottom: [
        'max(8.2, min(12.0, 19.0 - 2 * $bastionH * tan($batterDeg)))',
        'max(6.4, min(9.4, 15.0 - 2 * $bastionH * tan($batterDeg)))',
      ],
      height: '$crownH',
      batterDeg: '$batterDeg * 0.85 + 3',
    },
    {
      id: 'crown_brass_oculus',
      label: 'Solar brass crest band',
      op: 'box',
      material: 'brass',
      pos: [0, '3.0 + $bastionH + $crownH - 0.35', -1.6],
      size: [5.2, 0.55, 3.8],
    },
  ];

  // v2 adds twin desert sentinel obelisks + flanking ceremonial pylons + taller ziggurat
  const v2Params: CadParamDef[] = baseParams.map((p) =>
    p.id === 'batterDeg'
      ? { ...p, value: 19 }
      : p.id === 'crownH'
        ? { ...p, value: 8.5 }
        : { ...p },
  );

  const v2Parts: CadPartOp[] = [
    ...v1Parts,
    {
      id: 'west_sentinel_pylon',
      label: 'West approach sentinel monolith',
      op: 'frustum',
      material: 'basalt',
      pos: [-7.6, 0, 10.6],
      bottom: [2.4, 2.4],
      height: 8.8,
      batterDeg: 6,
    },
    {
      id: 'east_sentinel_pylon',
      label: 'East approach sentinel monolith',
      op: 'frustum',
      material: 'basalt',
      pos: [7.6, 0, 10.6],
      bottom: [2.4, 2.4],
      height: 8.8,
      batterDeg: 6,
    },
    {
      id: 'west_sentinel_cap',
      label: 'West brass beacon cap',
      op: 'box',
      material: 'brass',
      pos: [-7.6, 8.8, 10.6],
      size: [1.1, 0.45, 1.1],
    },
    {
      id: 'east_sentinel_cap',
      label: 'East brass beacon cap',
      op: 'box',
      material: 'brass',
      pos: [7.6, 8.8, 10.6],
      size: [1.1, 0.45, 1.1],
    },
    {
      id: 'upper_solar_spire',
      label: 'Upper windtrap sanctuary',
      op: 'frustum',
      material: 'sandstone',
      pos: [0, '3.0 + $bastionH + $crownH', -1.6],
      bottom: [5.0, 3.8],
      height: 3.2,
      batterDeg: 16,
    },
  ];

  const base = initCadArtifactMeta(
    {
      windowLabel: '3D CAD',
      summary: 'Brutalist desert monolith inspired by Arrakeen architecture — battered limestone bastions, recessed gateway threshold, and thermal wind-slit fins.',
      params: baseParams,
      parts: v1Parts,
      lightingPreset: 'arrakis',
      agentName: 'cad-architect',
    },
    now - 12000,
  );

  const withV2 = appendCadRevision(
    base,
    {
      params: v2Params,
      parts: v2Parts,
      lightingPreset: 'arrakis',
      label: 'Sentinel pylons + sanctuary crown',
      author: 'cad-architect',
    },
    now,
  );

  return { ...withV2, presetId: 'arrakis-citadel' };
}

export function createCliffHouseSpec(now = Date.now()): CadArtifactMeta {
  const baseParams: CadParamDef[] = [
    { id: 'cantilever', label: 'Cantilever reach', value: 7.5, min: 3, max: 12, step: 0.5, unit: 'm' },
    { id: 'mainH', label: 'Living volume', value: 4.8, min: 3.4, max: 7.0, step: 0.2, unit: 'm' },
    { id: 'windowCols', label: 'Window bays', value: 3, min: 1, max: 5, step: 1, unit: '' },
    { id: 'upperH', label: 'Studio penthouse', value: 3.6, min: 2.4, max: 5.5, step: 0.2, unit: 'm' },
  ];

  const v1Parts: CadPartOp[] = [
    {
      id: 'cliff_basalt_plinth',
      label: 'Stepped cliff foundation',
      op: 'frustum',
      material: 'basalt',
      pos: [-2.5, 0, -1],
      bottom: [20, 14],
      height: 3.2,
      batterDeg: 14,
    },
    {
      id: 'courtyard_l_slab',
      label: 'Extruded L-plan concrete deck',
      op: 'extrude',
      material: 'concrete',
      pos: [0, 3.2, 0],
      height: 0.9,
      profile: [
        [-11, -7],
        [10, -7],
        [10, -1.5],
        [1.5, -1.5],
        [1.5, 6.5],
        [-11, 6.5],
      ],
    },
    {
      id: 'rear_retaining_core',
      label: 'Rear monolithic concrete core',
      op: 'box',
      material: 'concrete',
      pos: [-3.5, 4.1, -5.8],
      size: [14, '$mainH', 2.2],
    },
    {
      id: 'panoramic_glazing_wall',
      label: 'Pierced panoramic ocean facade',
      op: 'cutout',
      material: 'limestone',
      pos: [-1.2, 4.1, 2.4],
      width: 14.5,
      height: '$mainH',
      depth: 0.85,
      cols: '$windowCols',
      rows: 1,
      frame: 0.55,
      sillHeight: 0.7,
    },
    {
      id: 'main_roof_cantilever',
      label: 'Cantilevered concrete roof canopy',
      op: 'extrude',
      material: 'concrete',
      pos: [0, '4.1 + $mainH', 0],
      height: 0.85,
      profile: [
        [-11.5, -7.2],
        ['4.5 + $cantilever', -7.2],
        ['4.5 + $cantilever', 3.4],
        [-11.5, 3.4],
      ],
    },
    {
      id: 'entry_steps',
      label: 'Courtyard stone steps',
      op: 'steps',
      material: 'sandstone',
      pos: [-7.2, 0, 7.6],
      width: 4.4,
      height: 3.2,
      depth: 4.2,
      count: 8,
      direction: '+z',
    },
  ];

  const v2Parts: CadPartOp[] = [
    ...v1Parts,
    {
      id: 'upper_studio_pavilion',
      label: 'Upper studio cantilevered wing',
      op: 'cutout',
      material: 'sandstone',
      pos: [2.2, '4.95 + $mainH', -1.8],
      width: '6.5 + $cantilever * 0.55',
      height: '$upperH',
      depth: 5.6,
      cols: 2,
      rows: 1,
      frame: 0.55,
      sillHeight: 0.65,
    },
    {
      id: 'upper_roof_fascia',
      label: 'Upper brass shadow fascia',
      op: 'box',
      material: 'brass',
      pos: [2.2, '4.95 + $mainH + $upperH', -1.8],
      size: ['7.1 + $cantilever * 0.55', 0.35, 6.2],
    },
  ];

  const base = initCadArtifactMeta(
    {
      presetId: 'cliff-house',
      windowLabel: '3D CAD',
      summary: 'Brutalist concrete cliff residence with extruded L-plan floorplates, pierced ocean-view window bays, and cantilevered roof canopy.',
      params: baseParams,
      parts: v1Parts,
      lightingPreset: 'arrakis',
      agentName: 'cad-architect',
    },
    now - 10000,
  );

  const withV2 = appendCadRevision(
    base,
    {
      params: baseParams,
      parts: v2Parts,
      lightingPreset: 'arrakis',
      label: 'Upper studio wing + brass fascia',
      author: 'cad-architect',
    },
    now,
  );
  return { ...withV2, presetId: 'cliff-house' };
}

export function createDesertObservatorySpec(now = Date.now()): CadArtifactMeta {
  const baseParams: CadParamDef[] = [
    { id: 'domeR', label: 'Dome radius', value: 7.4, min: 4.5, max: 10.5, step: 0.3, unit: 'm' },
    { id: 'drumH', label: 'Drum height', value: 6.2, min: 3.5, max: 11, step: 0.4, unit: 'm' },
    { id: 'pillars', label: 'Colonnade count', value: 12, min: 6, max: 18, step: 2, unit: '' },
  ];

  const v1Parts: CadPartOp[] = [
    {
      id: 'observatory_plinth',
      label: 'Octagonal stone terrace',
      op: 'prism',
      material: 'basalt',
      pos: [0, 0, 0],
      sides: 8,
      radiusBottom: '$domeR + 5.4',
      radiusTop: '$domeR + 4.4',
      height: 2.0,
    },
    {
      id: 'colonnade_ring',
      label: 'Circular solar colonnade',
      op: 'ring-array',
      material: 'concrete',
      pos: [0, 2.0, 0],
      count: '$pillars',
      radius: '$domeR + 2.4',
      size: [0.95, '$drumH', 1.15],
    },
    {
      id: 'observatory_drum',
      label: 'Battered limestone drum',
      op: 'cylinder',
      material: 'limestone',
      pos: [0, 2.0, 0],
      radiusBottom: '$domeR',
      radiusTop: '$domeR * 0.92',
      height: '$drumH',
      segments: 28,
    },
    {
      id: 'revolved_monolith_dome',
      label: 'Revolved sandstone dome',
      op: 'revolve',
      material: 'sandstone',
      pos: [0, '2.0 + $drumH', 0],
      segments: 28,
      profile: [
        ['$domeR * 0.92', 0],
        ['$domeR * 0.88', 1.6],
        ['$domeR * 0.72', 3.4],
        ['$domeR * 0.42', 4.9],
        [0.45, 5.8],
        [0, 6.0],
      ],
    },
    {
      id: 'sighting_portal',
      label: 'Equinox sighting portal',
      op: 'cutout',
      material: 'obsidian',
      pos: [0, 2.0, '$domeR + 1.8'],
      width: 5.6,
      height: '$drumH * 0.88',
      depth: 1.6,
      cols: 1,
      rows: 1,
      frame: 1.0,
      sillHeight: 0.4,
    },
  ];

  const v2Parts: CadPartOp[] = [
    ...v1Parts,
    {
      id: 'equatorial_brass_ring',
      label: 'Brass equatorial astrolabe ring',
      op: 'revolve',
      material: 'brass',
      pos: [0, '2.0 + $drumH - 0.3', 0],
      segments: 32,
      profile: [
        ['$domeR * 0.94', 0],
        ['$domeR * 1.04', 0.25],
        ['$domeR * 1.04', 0.65],
        ['$domeR * 0.94', 0.9],
      ],
    },
    {
      id: 'approach_steps',
      label: 'Meridian approach stair',
      op: 'steps',
      material: 'limestone',
      pos: [0, 0, '$domeR + 4.4'],
      width: 4.8,
      height: 2.0,
      depth: 3.4,
      count: 6,
      direction: '+z',
    },
  ];

  const base = initCadArtifactMeta(
    {
      presetId: 'desert-observatory',
      windowLabel: '3D CAD',
      summary: 'Monolithic desert observatory combining a revolved sandstone dome, circular solar colonnade, and recessed equinox sighting portal.',
      params: baseParams,
      parts: v1Parts,
      lightingPreset: 'arrakis',
      agentName: 'cad-architect',
    },
    now - 10000,
  );

  const withV2 = appendCadRevision(
    base,
    {
      params: baseParams,
      parts: v2Parts,
      lightingPreset: 'arrakis',
      label: 'Brass equatorial ring + meridian stair',
      author: 'cad-architect',
    },
    now,
  );
  return { ...withV2, presetId: 'desert-observatory' };
}

export function createMonolithSpeakerSpec(now = Date.now()): CadArtifactMeta {
  const baseParams: CadParamDef[] = [
    { id: 'cabH', label: 'Enclosure height', value: 11.0, min: 7, max: 16, step: 0.5, unit: 'm' },
    { id: 'cabW', label: 'Cabinet width', value: 6.4, min: 4.8, max: 9.0, step: 0.2, unit: 'm' },
    { id: 'hornR', label: 'Waveguide radius', value: 2.1, min: 1.2, max: 2.9, step: 0.1, unit: 'm' },
  ];

  const v1Parts: CadPartOp[] = [
    {
      id: 'isolation_plinth',
      label: 'Machined basalt isolation base',
      op: 'box',
      material: 'basalt',
      pos: [0, 0, 0],
      size: ['$cabW + 1.0', 0.8, 6.2],
    },
    {
      id: 'chamfered_enclosure',
      label: 'Extruded chamfered obsidian cabinet',
      op: 'extrude',
      material: 'obsidian',
      pos: [0, 0.8, 0],
      height: '$cabH',
      profile: [
        ['-$cabW * 0.42', -2.7],
        ['$cabW * 0.42', -2.7],
        ['$cabW * 0.5', -2.1],
        ['$cabW * 0.5', 2.1],
        ['$cabW * 0.42', 2.7],
        ['-$cabW * 0.42', 2.7],
        ['-$cabW * 0.5', 2.1],
        ['-$cabW * 0.5', -2.1],
      ],
    },
    {
      id: 'front_baffle_bezel',
      label: 'Pierced acoustic front baffle',
      op: 'cutout',
      material: 'concrete',
      pos: [0, 1.3, 2.75],
      width: '$cabW * 0.82',
      height: '$cabH - 1.0',
      depth: 0.45,
      cols: 1,
      rows: 2,
      frame: 0.55,
      sillHeight: 0.65,
    },
  ];

  const v2Parts: CadPartOp[] = [
    ...v1Parts,
    {
      id: 'brass_waveguide_horn',
      label: 'Revolved brass acoustic horn',
      op: 'revolve',
      material: 'brass',
      pos: [0, '0.8 + $cabH', 0.4],
      segments: 32,
      profile: [
        ['$hornR * 0.35', 0],
        ['$hornR * 0.48', 0.55],
        ['$hornR * 0.78', 1.15],
        ['$hornR', 1.75],
        ['$hornR * 0.88', 1.95],
        ['$hornR * 0.24', 0.45],
      ],
    },
    {
      id: 'rotary_control_dial',
      label: 'Knurled brass volume dial',
      op: 'cylinder',
      material: 'brass',
      pos: ['$cabW * 0.26', '0.8 + $cabH', 1.6],
      radiusBottom: 0.65,
      radiusTop: 0.6,
      height: 0.55,
      segments: 24,
    },
  ];

  const base = initCadArtifactMeta(
    {
      presetId: 'monolith-speaker',
      windowLabel: '3D CAD',
      summary: 'Industrial acoustic monolith with extruded chamfered obsidian enclosure, pierced front baffle bezel, and revolved brass waveguide horn.',
      params: baseParams,
      parts: v1Parts,
      lightingPreset: 'arrakis',
      agentName: 'cad-architect',
    },
    now - 10000,
  );

  const withV2 = appendCadRevision(
    base,
    {
      params: baseParams,
      parts: v2Parts,
      lightingPreset: 'arrakis',
      label: 'Brass waveguide horn + rotary dial',
      author: 'cad-architect',
    },
    now,
  );
  return { ...withV2, presetId: 'monolith-speaker' };
}

export const CAD_PRESET_LIST: readonly { id: CadPresetId; label: string; title: string }[] = [
  { id: 'arrakis-citadel', label: 'Arrakis Citadel', title: 'Arrakis Citadel — Monolith Study' },
  { id: 'cliff-house', label: 'Cliff House', title: 'Brutalist Cliff House — Cantilever Study' },
  { id: 'desert-observatory', label: 'Observatory', title: 'Solstice Observatory — Dome Study' },
  { id: 'monolith-speaker', label: 'Acoustic Monolith', title: 'Atelier Acoustic Monolith — Hardware CAD' },
] as const;

export function createCadPresetSpec(presetId: CadPresetId, now = Date.now()): CadArtifactMeta {
  switch (presetId) {
    case 'cliff-house':
      return createCliffHouseSpec(now);
    case 'desert-observatory':
      return createDesertObservatorySpec(now);
    case 'monolith-speaker':
      return createMonolithSpeakerSpec(now);
    case 'arrakis-citadel':
    default:
      return createArrakisCitadelSpec(now);
  }
}

export function computeCadRevisionDiff(cad: CadArtifactMeta): CadRevisionDiff | null {
  const revs = cad.revisions ?? [];
  if (revs.length < 2) return null;
  const activeVer = cad.activeVersion ?? revs[revs.length - 1].version;
  const curIdx = revs.findIndex((r) => r.version === activeVer);
  if (curIdx <= 0) return null;
  const prev = revs[curIdx - 1];
  const cur = revs[curIdx];

  const prevParts = new Map(prev.parts.map((p) => [p.id, JSON.stringify(p)]));
  const curParts = new Map(cur.parts.map((p) => [p.id, JSON.stringify(p)]));

  const addedPartIds: string[] = [];
  const modifiedPartIds: string[] = [];
  const removedPartIds: string[] = [];

  for (const [id, sig] of curParts) {
    if (!prevParts.has(id)) addedPartIds.push(id);
    else if (prevParts.get(id) !== sig) modifiedPartIds.push(id);
  }
  for (const id of prevParts.keys()) {
    if (!curParts.has(id)) removedPartIds.push(id);
  }

  const prevParams = new Map(prev.params.map((p) => [p.id, p]));
  const paramDeltas: CadRevisionDiff['paramDeltas'] = [];
  for (const p of cur.params) {
    const old = prevParams.get(p.id);
    if (old && old.value !== p.value) {
      paramDeltas.push({ id: p.id, label: p.label, before: old.value, after: p.value, unit: p.unit });
    }
  }

  const bits: string[] = [];
  if (addedPartIds.length) bits.push(`+${addedPartIds.length} added`);
  if (modifiedPartIds.length) bits.push(`~${modifiedPartIds.length} edited`);
  if (removedPartIds.length) bits.push(`-${removedPartIds.length} removed`);
  if (paramDeltas.length) bits.push(`${paramDeltas.length} param${paramDeltas.length === 1 ? '' : 's'}`);

  return {
    fromVersion: prev.version,
    toVersion: cur.version,
    addedPartIds,
    modifiedPartIds,
    removedPartIds,
    paramDeltas,
    summary: bits.length > 0 ? `${bits.join(' · ')} vs v${prev.version}` : `No geometry delta vs v${prev.version}`,
  };
}

export function updateCadPartMaterial(
  current: CadArtifactMeta,
  partId: string,
  material: CadMaterialKind,
  customColor?: string,
): CadArtifactMeta {
  const matDef = CAD_MATERIAL_PALETTE[material] ?? CAD_MATERIAL_PALETTE.sandstone;
  let changed = false;
  const parts = current.parts.map((p) => {
    if (p.id !== partId) return p;
    changed = true;
    return {
      ...p,
      material,
      color: customColor ?? matDef.color,
    };
  });
  if (!changed) return current;
  const compiled = evaluateCadModel({ params: current.params, parts });
  const activeVersion = current.activeVersion ?? 1;
  const revisions = current.revisions?.map((r) =>
    r.version === activeVersion ? { ...r, parts: parts.map((p) => ({ ...p })) } : r,
  );
  return {
    ...current,
    parts,
    revisions,
    telemetry: compiled.telemetry,
  };
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.5;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface SeededCadResult {
  title: string;
  cad: CadArtifactMeta;
  usedColors: string[];
  presetId: CadPresetId;
  sourceIds: string[];
}

/**
 * Deterministic local Reference-to-CAD seeder: extracts color palettes, aspect ratios,
 * and architectural massing cues from selected canvas items (images, sketches, notes,
 * color palettes) and synthesizes a tailored parametric 3D CAD study with zero cloud calls.
 */
export function seedCadFromReferences(
  refs: ReadonlyArray<ReferenceItem>,
  now = Date.now(),
): SeededCadResult {
  const sources = refs.filter((r) => !r.cadArtifact && r.kind !== 'folder');
  const corpus = sources
    .map((r) => `${r.title} ${r.subtitle ?? ''} ${r.note ?? ''} ${(r.tags ?? []).join(' ')}`)
    .join(' ')
    .toLowerCase();

  // Extract unique 6-digit hex colors from palette items, notes, and metadata
  const hexSet = new Set<string>();
  const hexRe = /#([0-9a-f]{6})\b/gi;
  for (const item of sources) {
    const fields = [
      item.typography?.specimenLine ?? '',
      item.typography?.backgroundHex ?? '',
      item.typography?.inkHex ?? '',
      item.subtitle ?? '',
      item.note ?? '',
      item.title ?? '',
    ];
    for (const f of fields) {
      let m: RegExpExecArray | null;
      hexRe.lastIndex = 0;
      while ((m = hexRe.exec(f)) !== null) {
        hexSet.add(`#${m[1].toUpperCase()}`);
      }
    }
  }
  const usedColors = Array.from(hexSet).slice(0, 6);

  // Pick architectural archetype by keyword weight + average reference aspect ratio
  const scores: Record<CadPresetId, number> = {
    'arrakis-citadel': 0,
    'cliff-house': 0,
    'desert-observatory': 0,
    'monolith-speaker': 0,
  };
  if (/(dune|arrakis|citadel|ziggurat|monolith|fortress|batter|sand|desert|brutalist|temple|pyramid)/.test(corpus)) {
    scores['arrakis-citadel'] += 4;
  }
  if (/(cliff|cantilever|house|villa|residence|ocean|pavilion|concrete|glazing|terrace|interior)/.test(corpus)) {
    scores['cliff-house'] += 4;
  }
  if (/(observatory|dome|rotunda|solar|equinox|astro|cylinder|oculus|colonnade|ring)/.test(corpus)) {
    scores['desert-observatory'] += 4;
  }
  if (/(speaker|audio|dac|amp|hardware|industrial|chassis|machined|product|knob|horn|enclosure|desktop)/.test(corpus)) {
    scores['monolith-speaker'] += 4;
  }

  let avgAspect = 1.2;
  if (sources.length > 0) {
    avgAspect =
      sources.reduce((sum, s) => sum + (s.width / Math.max(1, s.height)), 0) / sources.length;
    if (avgAspect > 1.38) scores['cliff-house'] += 1.5;
    else if (avgAspect < 0.92) scores['monolith-speaker'] += 1.5;
    else scores['arrakis-citadel'] += 1;
  }

  const presetId = (Object.keys(scores) as CadPresetId[]).reduce((best, id) =>
    scores[id] > scores[best] ? id : best,
  'arrakis-citadel');

  let cad = createCadPresetSpec(presetId, now);

  // Tune parametric dimensions subtly based on reference cues
  const paramPatch: Record<string, number> = {};
  if (presetId === 'arrakis-citadel') {
    if (/(tall|tower|spire|monumental|soaring)/.test(corpus)) paramPatch.bastionH = 17.5;
    if (/(steep|sharp|pyramid)/.test(corpus)) paramPatch.batterDeg = 22;
  } else if (presetId === 'cliff-house') {
    if (/(wide|horizon|long|dramatic|cantilever)/.test(corpus)) paramPatch.cantilever = 9.5;
  } else if (presetId === 'desert-observatory') {
    if (/(grand|wide|vast|cathedral)/.test(corpus)) paramPatch.domeR = 8.6;
  } else if (presetId === 'monolith-speaker') {
    if (/(tall|tower|floor)/.test(corpus)) paramPatch.cabH = 13.5;
  }
  if (Object.keys(paramPatch).length > 0) {
    cad = updateCadParamValues(cad, paramPatch);
  }

  // Infuse extracted palette tones sorted by luminance onto dark/mid/light CAD materials
  if (usedColors.length >= 2) {
    const sorted = [...usedColors].sort((a, b) => hexLuminance(a) - hexLuminance(b));
    const darkHex = sorted[0];
    const midHex = sorted[Math.floor(sorted.length / 2)];
    const lightHex = sorted[sorted.length - 1];
    const accentHex = usedColors.find((c) => c !== darkHex && c !== lightHex) ?? midHex;

    const tintedParts = cad.parts.map((part) => {
      if (part.material === 'basalt' || part.material === 'obsidian') {
        return { ...part, color: darkHex };
      }
      if (part.material === 'sandstone' || part.material === 'concrete' || part.material === 'terracotta') {
        return { ...part, color: midHex };
      }
      if (part.material === 'limestone' || part.material === 'clay') {
        return { ...part, color: lightHex };
      }
      if (part.material === 'brass') {
        return { ...part, color: accentHex };
      }
      return part;
    });
    const compiled = evaluateCadModel({ params: cad.params, parts: tintedParts });
    const activeVer = cad.activeVersion ?? 1;
    cad = {
      ...cad,
      parts: tintedParts,
      revisions: cad.revisions?.map((r) =>
        r.version === activeVer ? { ...r, parts: tintedParts.map((p) => ({ ...p })) } : r,
      ),
      telemetry: compiled.telemetry,
    };
  }

  const presetMeta = CAD_PRESET_LIST.find((p) => p.id === presetId);
  const firstRefTitle = sources[0]?.title?.trim();
  const title =
    firstRefTitle && sources.length > 0
      ? `${firstRefTitle.slice(0, 32)} — 3D Study`
      : presetMeta?.title ?? 'Seeded 3D CAD Study';

  const summary =
    sources.length > 0
      ? `Seeded from ${sources.length} canvas reference${sources.length === 1 ? '' : 's'}${usedColors.length ? ` (${usedColors.slice(0, 3).join(', ')})` : ''} using ${presetMeta?.label ?? presetId} massing.`
      : cad.summary;

  return {
    title,
    cad: { ...cad, summary, agentName: 'relic-seed' },
    usedColors,
    presetId,
    sourceIds: sources.map((s) => s.id),
  };
}

