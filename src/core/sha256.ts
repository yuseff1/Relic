/** Full 256-bit RFC 6234 SHA-256 content addressing with WebCrypto fast path and pure-TS streaming fallback (INV-004). */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SUBTLE_MAX_BYTES = 16 * 1024 * 1024;
const STREAM_CHUNK_BYTES = 1024 * 1024;
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export class Sha256Hasher {
  private readonly h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  private readonly block = new Uint8Array(64);
  private readonly w = new Uint32Array(64);
  private blockLen = 0;
  private totalBytes = 0;

  update(data: Uint8Array): this {
    let off = 0;
    const len = data.length;
    this.totalBytes += len;
    if (this.blockLen > 0) {
      const take = Math.min(64 - this.blockLen, len);
      this.block.set(data.subarray(0, take), this.blockLen);
      this.blockLen += take; off += take;
      if (this.blockLen === 64) { this.compress(this.block, 0); this.blockLen = 0; }
    }
    while (off + 64 <= len) { this.compress(data, off); off += 64; }
    if (off < len) { this.block.set(data.subarray(off), 0); this.blockLen = len - off; }
    return this;
  }

  digest(): Uint8Array {
    const bitLen = BigInt(this.totalBytes) * 8n;
    const pad = new Uint8Array(this.blockLen < 56 ? 64 - this.blockLen : 128 - this.blockLen);
    pad[0] = 0x80;
    const view = new DataView(pad.buffer);
    view.setUint32(pad.length - 8, Number((bitLen >> 32n) & 0xffffffffn), false);
    view.setUint32(pad.length - 4, Number(bitLen & 0xffffffffn), false);
    let off = 0;
    if (this.blockLen > 0) {
      const fill = 64 - this.blockLen;
      this.block.set(pad.subarray(0, fill), this.blockLen);
      this.compress(this.block, 0);
      off = fill; this.blockLen = 0;
    }
    while (off < pad.length) { this.compress(pad, off); off += 64; }
    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) outView.setUint32(i * 4, this.h[i], false);
    return out;
  }

  digestHex(): string { return bytesToHex(this.digest()); }

  private compress(buf: Uint8Array, off: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) { const j = off + i * 4; w[i] = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0; }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = this.h;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    this.h[0] = (this.h[0] + a) >>> 0; this.h[1] = (this.h[1] + b) >>> 0; this.h[2] = (this.h[2] + c) >>> 0; this.h[3] = (this.h[3] + d) >>> 0;
    this.h[4] = (this.h[4] + e) >>> 0; this.h[5] = (this.h[5] + f) >>> 0; this.h[6] = (this.h[6] + g) >>> 0; this.h[7] = (this.h[7] + h) >>> 0;
  }
}

export const sha256Bytes = (data: Uint8Array): Uint8Array => new Sha256Hasher().update(data).digest();
export const sha256Hex = (data: Uint8Array): string => new Sha256Hasher().update(data).digestHex();

export async function computeBlobSha256(blob: Blob, options?: { disableSubtle?: boolean }): Promise<string> {
  if (!options?.disableSubtle && typeof crypto !== 'undefined' && crypto.subtle && blob.size <= SUBTLE_MAX_BYTES) {
    try { return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))); } catch { /* fallback */ }
  }
  const hasher = new Sha256Hasher();
  if (typeof blob.stream === 'function') {
    const reader = blob.stream().getReader();
    try {
      while (true) { const { done, value } = await reader.read(); if (done) break; if (value?.byteLength) hasher.update(value); }
      return hasher.digestHex();
    } finally { reader.releaseLock(); }
  }
  for (let off = 0; off < blob.size; off += STREAM_CHUNK_BYTES) {
    hasher.update(new Uint8Array(await blob.slice(off, Math.min(blob.size, off + STREAM_CHUNK_BYTES)).arrayBuffer()));
  }
  return hasher.digestHex();
}
