import type { CanvasTheme } from '../../canvas/CanvasEngine';
import type { GlassOptics } from './glass-layer';

/**
 * Relic Liquid Glass optical presets modeled after Apple iOS 26 / macOS Tahoe
 * and ChatGPT's `.buttonStyle(.glass)` controls:
 * - Convex bezel Snell refraction (`bendMode: 'bezel'`) + subtle 6.5% lens magnification
 * - 7-tap spectral chromatic dispersion along curved edges
 * - Resolution-independent hardware-mipmapped optical diffusion (`clearBlur` / `clearBlurEdge`)
 * - Signature diagonal 1.22px specular rim (`rimShine`) + cursor-reactive fresnel highlight
 * - Zero `mirror` GPU readbacks (`mirror: 0`) for guaranteed 120–240Hz same-frame VSync smoothness
 */
const LIGHT_GLASS_OPTICS: GlassOptics = {
  tintColor: '#FFFFFF',
  bendMode: 'bezel',
  bendDepth: 0.54,
  refraction: 2.2,
  zoom: 1.065,
  dispersion: 0.55,
  clearBlur: 0.95,
  clearBlurEdge: 1.55,
  saturation: 1.65,
  rimShine: 0.96,
  rim: 0.52,
  rimWidth: 0.9,
  fresnel: 0.9,
  inner: 0.1,
  reflection: 0.08,
  caustic: 0.22,
  mirror: 0,
  outlineColor: '#000000',
  outlineAlpha: 0.085,
  outlineWidth: 0.75,
  shadow: 0.56,
  shadowSoftness: 0.8,
  shadowOffset: 0.48,
};

const DARK_GLASS_OPTICS: GlassOptics = {
  tintColor: '#141414',
  bendMode: 'bezel',
  bendDepth: 0.54,
  refraction: 2.2,
  zoom: 1.065,
  dispersion: 0.58,
  clearBlur: 0.95,
  clearBlurEdge: 1.55,
  saturation: 1.65,
  rimShine: 0.68,
  rim: 0.72,
  rimWidth: 0.9,
  fresnel: 0.98,
  inner: 0.18,
  reflection: 0.12,
  caustic: 0.3,
  mirror: 0,
  borderColor: '#FFFFFF',
  borderAlpha: 0.14,
  borderWidth: 0.75,
  outlineColor: '#000000',
  outlineAlpha: 0.38,
  outlineWidth: 0.75,
  shadow: 0.78,
  shadowSoftness: 0.85,
  shadowOffset: 0.52,
};

export function getRelicGlassOptics(theme: CanvasTheme): GlassOptics {
  return theme === 'dark' ? DARK_GLASS_OPTICS : LIGHT_GLASS_OPTICS;
}

export function getRelicGlassTint(theme: CanvasTheme): number {
  const reducedTransparency =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
  if (reducedTransparency) {
    return theme === 'dark' ? 0.92 : 0.9;
  }
  return theme === 'dark' ? 0.3 : 0.4;
}
