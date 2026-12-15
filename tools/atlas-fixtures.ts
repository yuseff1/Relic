// Frozen protocol v1. Pixels and triplet labels are independent of Atlas.
export function sample(seed: number, variant = 0) {
  const rgba = new Uint8ClampedArray(32 * 32 * 4);
  const x0 = 7 + seed % 19, y0 = 7 + Math.floor(seed / 19) % 19;
  const tone = seed * 73 % 140;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    // Reflection preserves the exact palette. Change the central shape separately.
    const dx = (variant === 3 ? 31 - x : x) - x0;
    const dy = (variant === 3 ? 31 - y : y) - y0;
    const on = (variant === 2 ? Math.abs(dx) + Math.abs(dy) < 7 : dx*dx + dy*dy < 25)
      || (dy === 6 && Math.abs(dx) < 7);
    const red = on ? 250 : tone, blue = on ? 155 : 32;
    rgba.set([variant === 1 ? blue : red, on ? 230 : 38, variant === 1 ? red : blue, 255], (y*32+x)*4);
  }
  return rgba;
}
export function trials(start: number, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const seed = start + i;
    const positive = i % 3; // duplicate, recolor, changed shape
    return [sample(seed), sample(seed, positive), sample(seed, 3)];
  });
}

// Real controls curated by visual form. These are engineering labels, never human votes.
export const controls = [
  ['fixture_brutalist_concrete_1797085448728.jpg', 'photograph'],
  ['fixture_editorial_fashion_1797085449585.jpg', 'photograph'],
  ['fixture_industrial_audio_1797085448962.jpg', 'photograph'],
  ['fixture_swiss_poster_1797085447037.jpg', 'graphic layout'],
  ['fixture_website_editorial_1797085448215.jpg', 'graphic layout'],
] as const;
