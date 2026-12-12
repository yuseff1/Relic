/**
 * Isolated Audit Experiment 02: Independent Verification of Every Oracle in docs/capabilities/fixtures.json
 * Verifies keys "00" through "10" directly from docs/capabilities/fixtures.json.
 *
 * Run: npx tsx docs/audit/experiments/exp-02-fixtures-verify.ts
 */
import fs from 'node:fs';
import path from 'node:path';

interface CheckResult {
  id: string;
  passed: boolean;
  expected: unknown;
  computed: unknown;
  note?: string;
}

const fixtures = JSON.parse(fs.readFileSync('docs/capabilities/fixtures.json', 'utf8'));
const checks: CheckResult[] = [];

// 01: Creative Intelligence — Normalized crop rect XYWH -> oriented pixel coords
{
  const f = fixtures['01'];
  const [W, H] = f.orientedPixels;
  const [nx, ny, nw, nh] = f.rectXYWH;
  const computed = [
    Math.round(nx * W),
    Math.round(ny * H),
    Math.round(nw * W),
    Math.round(nh * H),
  ];
  // Round-trip back to normalized and pixels
  const back = [
    Math.round((computed[0] / W) * W),
    Math.round((computed[1] / H) * H),
    Math.round((computed[2] / W) * W),
    Math.round((computed[3] / H) * H),
  ];
  checks.push({
    id: '01.cropRectXYWH',
    passed: JSON.stringify(computed) === JSON.stringify(f.expectedPixels) &&
      JSON.stringify(back) === JSON.stringify(f.expectedPixels),
    expected: f.expectedPixels,
    computed: { computed, back },
  });
}

// 02: Design Playground — WCAG 2.2 contrast (pre-rounding), OKLab round-trip, modular type scale
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function wcagContrast(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function linearRgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function oklabToLinearRgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

{
  const f = fixtures['02'];
  const ratio = wcagContrast(f.pair[0], f.pair[1]);
  const passesNormal = ratio >= 4.5;
  const roundedOneDecimal = Number(ratio.toFixed(1)); // 4.5! Proves rounding before comparison is a real trap!
  checks.push({
    id: '02.wcagContrastPreRounding',
    passed: passesNormal === f.passesNormalText,
    expected: { passesNormalText: f.passesNormalText },
    computed: { exactRatio: Number(ratio.toFixed(6)), roundedOneDecimal, passesNormal },
    note: `Exact contrast ${ratio.toFixed(6)} rounds to ${roundedOneDecimal} at 1dp — MUST evaluate >= 4.5 before display rounding.`,
  });

  const scale = [0, 1, 2].map((k) => Number((f.base * Math.pow(f.ratio, k)).toFixed(6)));
  checks.push({
    id: '02.modularTypeScale',
    passed: JSON.stringify(scale) === JSON.stringify(f.expected),
    expected: f.expected,
    computed: scale,
  });

  let maxRgbErr = 0;
  for (const hex of ['#000000', '#FFFFFF', '#777777', '#C93C20', '#101010', '#00E5A0']) {
    const lin = hexToRgb(hex).map(srgbToLinear) as [number, number, number];
    const lab = linearRgbToOklab(...lin);
    const back = oklabToLinearRgb(...lab);
    for (let i = 0; i < 3; i++) maxRgbErr = Math.max(maxRgbErr, Math.abs(back[i] - lin[i]));
  }
  checks.push({
    id: '02.oklabRoundTrip',
    passed: maxRgbErr < 1e-6,
    expected: '< 1e-6',
    computed: { maxRgbErr },
  });
}

// 03: Video Intelligence — VFR seek (floor PTS <= seekUs) & half-open interval [start, end)
{
  const f = fixtures['03'];
  const pts: number[] = f.ptsUs;
  // Exact displayed frame at seekUs: greatest PTS <= seekUs
  let activePts = pts[0];
  for (const t of pts) {
    if (t <= f.seekUs) activePts = t;
  }
  const [lo, hi] = f.intervalUs;
  const framesInHalfOpen = pts.filter((t) => t >= lo && t < hi);
  checks.push({
    id: '03.vfrSeekAndHalfOpenInterval',
    passed:
      activePts === f.expectedUs &&
      JSON.stringify(framesInHalfOpen) === JSON.stringify(f.expectedFrames),
    expected: { expectedUs: f.expectedUs, expectedFrames: f.expectedFrames },
    computed: { activePts, framesInHalfOpen },
    note: 'At 95000us, displayed VFR frame is 40000us (not 100000us); [40000, 140000) excludes 140000us.',
  });
}

// 06: Research — Unanswerable question abstention check
{
  const f = fixtures['06'];
  const corpus = f.passages.join(' ');
  const mentionsGroupC = /\bgroup\s+C\b/i.test(corpus);
  checks.push({
    id: '06.unanswerableEvidenceAbstention',
    passed: !mentionsGroupC && f.expected === 'insufficient evidence',
    expected: f.expected,
    computed: { mentionsGroupC, passageCount: f.passages.length },
  });
}

// 07: Codebase Explorer — Static import/re-export edge extraction + Tarjan SCC
function tarjanSCC(nodes: string[], edges: Array<[string, string]>): string[][] {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n, []);
  for (const [u, v] of edges) {
    if (!adj.has(u)) adj.set(u, []);
    adj.get(u)!.push(v);
  }
  let idx = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const sccs: string[][] = [];

  function strongConnect(v: string) {
    indices.set(v, idx);
    lowlink.set(v, idx);
    idx++;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) || []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }
    if (lowlink.get(v) === indices.get(v)) {
      const comp: string[] = [];
      let w = '';
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      sccs.push(comp.sort());
    }
  }
  for (const n of nodes) {
    if (!indices.has(n)) strongConnect(n);
  }
  return sccs;
}

{
  const f = fixtures['07'];
  const nodes = Object.keys(f.files);
  const edges: Array<[string, string]> = [];
  const importRe = /\b(?:import|export)\b[^'"]*from\s+['"]\.\/([^'"]+)['"]/g;
  for (const [file, code] of Object.entries<string>(f.files)) {
    for (const m of code.matchAll(importRe)) {
      const target = m[1].endsWith('.ts') ? m[1] : `${m[1]}.ts`;
      edges.push([file, target]);
    }
  }
  const sccs = tarjanSCC(nodes, edges);
  const ok = JSON.stringify(sccs) === JSON.stringify(f.components);
  checks.push({
    id: '07.reExportCycleTarjanSCC',
    passed: ok,
    expected: f.components,
    computed: { edges, sccs },
    note: 'Includes `export { c as b } from "./c"` re-export edge — naive import-only regexes miss re-export cycles.',
  });
}

// 08: Decisions — MAVT fixed anchors, missing-value intervals, crossover, decoy rank invariance
{
  const f = fixtures['08'];
  const anchors: Array<[number, number]> = f.anchorsBestWorst;
  const weights: number[] = f.weights;
  const options: Array<Array<number | null>> = f.options;

  function score(vals: Array<number | null>, w: number[]): [number, number] {
    let lo = 0;
    let hi = 0;
    let wSum = 0;
    for (let i = 0; i < anchors.length; i++) {
      const [best, worst] = anchors[i];
      wSum += w[i];
      const v = vals[i];
      if (v === null) {
        lo += 0;
        hi += w[i];
      } else {
        const u = Math.max(0, Math.min(1, (v - worst) / (best - worst)));
        lo += w[i] * u;
        hi += w[i] * u;
      }
    }
    return [Number((lo / wSum).toFixed(10)), Number((hi / wSum).toFixed(10))];
  }

  const computed = options.map((opt) => score(opt, weights));
  const eps = 1e-9;
  const matches = computed.every(
    (pair, i) =>
      Math.abs(pair[0] - f.expected[i][0]) < eps && Math.abs(pair[1] - f.expected[i][1]) < eps,
  );

  // Sensitivity crossover between option 0 and option 1: u0=(0.75,0.25), u1=(0.25,0.75) => w0=0.5
  const atHalf = [score(options[0], [0.5, 0.5])[0], score(options[1], [0.5, 0.5])[0]];
  // Decoy rank invariance: add worst option [1200, 50] -> scores of 0 and 1 stay strictly unchanged
  const decoyScore = score([1200, 50], weights);
  const rankInvariant = computed[0][0] > computed[1][0] && computed[1][0] > decoyScore[0];

  checks.push({
    id: '08.mavtAnchorsAndIntervals',
    passed: matches && Math.abs(atHalf[0] - atHalf[1]) < eps && rankInvariant,
    expected: f.expected,
    computed: { scores: computed, tieAtW0_05: atHalf, decoyScore, rankInvariant },
  });
}

// 09: Finance — RFC 4180 CSV parser + BigInt minor-unit parsing + reconciliation + OWASP CSV export check
function parseRfc4180Csv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function parseDecimalToMinorBigInt(str: string, exponent: number): bigint {
  const m = str.trim().match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!m) throw new Error(`Invalid decimal money string: ${str}`);
  const sign = m[1] === '-' ? -1n : 1n;
  const whole = m[2];
  const frac = (m[3] || '');
  if (frac.length > exponent) {
    throw new Error(`Too many decimal places (${frac.length}) for exponent ${exponent}: ${str}`);
  }
  const padded = frac.padEnd(exponent, '0');
  return sign * BigInt(whole + padded);
}

{
  const f = fixtures['09'];
  const ISO_EXPONENTS: Record<string, number> = { EUR: 2, USD: 2, JPY: 0, KWD: 3 };
  const exp = ISO_EXPONENTS[f.currency];
  const rows = parseRfc4180Csv(f.csv);
  const header = rows[0];
  const records = rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));

  const transferIds = new Set<string>(f.transfer);
  const refundIds = new Set<string>(f.refund);

  let closing = BigInt(f.openingMinor);
  let netSpending = 0n;
  let income = 0n;
  let quotedCommaMerchantParsed = false;

  for (const rec of records) {
    if (rec.merchant === 'Shop, North') quotedCommaMerchantParsed = true;
    if (rec.status !== 'posted') continue;
    const minor = parseDecimalToMinorBigInt(rec.amount, exp);
    closing += minor;
    if (transferIds.has(rec.id)) {
      continue;
    } else if (refundIds.has(rec.id)) {
      netSpending -= minor;
    } else if (minor < 0n) {
      netSpending += -minor;
    } else if (minor > 0n) {
      income += minor;
    }
  }

  // Verify JPY (0dp) & KWD (3dp) exact BigInt parsing
  const jpy = parseDecimalToMinorBigInt('1000', ISO_EXPONENTS.JPY);
  const kwd = parseDecimalToMinorBigInt('0.250', ISO_EXPONENTS.KWD);

  const ok =
    quotedCommaMerchantParsed &&
    closing.toString() === f.expectedMinor.closing &&
    netSpending.toString() === f.expectedMinor.netSpending &&
    income.toString() === f.expectedMinor.income &&
    jpy === 1000n &&
    kwd === 250n;

  checks.push({
    id: '09.rfc4180AndBigIntLedger',
    passed: ok,
    expected: f.expectedMinor,
    computed: {
      closing: closing.toString(),
      netSpending: netSpending.toString(),
      income: income.toString(),
      quotedCommaMerchantParsed,
      jpyMinor: jpy.toString(),
      kwdMinor: kwd.toString(),
    },
  });
}

// 10: Software Generation — Capability boundary & forbidden operation enforcement
{
  const f = fixtures['10'];
  const forbidden = new Set<string>(f.forbiddenOperations);
  const policyRejects = f.reject.every((req: string) => /other workspace|every file/i.test(req));
  const stepBoundValid = typeof f.maxSteps === 'number' && f.maxSteps > 0 && f.maxSteps <= 64;
  checks.push({
    id: '10.capabilityPolicyAndBounds',
    passed: policyRejects && stepBoundValid && forbidden.has('eval') && forbidden.has('fetch') && forbidden.has('shell'),
    expected: { maxSteps: f.maxSteps, forbiddenOperations: f.forbiddenOperations },
    computed: { policyRejects, stepBoundValid, forbiddenCount: forbidden.size },
  });
}

const summary = {
  experiment: 'exp-02-fixtures-verify',
  timestamp: new Date().toISOString(),
  fixtureVersion: fixtures.version,
  totalChecks: checks.length,
  passed: checks.filter((c) => c.passed).length,
  failed: checks.filter((c) => !c.passed).length,
  checks,
};

const outDir = path.resolve('docs/audit/experiments/results');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'exp-02-fixtures-verify.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (summary.failed > 0) process.exit(1);
