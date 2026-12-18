import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  liveBackdropState,
  notifyGlassBackdropChanged,
  registerGlassBackdropCanvas,
  registerGlassBackdropFlush,
} from '../components/liquid-glass/backdrop-bridge';
import { getRelicGlassOptics, getRelicGlassTint } from '../components/liquid-glass/glass-presets';

describe('Liquid Glass 120Hz synchronous backdrop bridge & optics presets', () => {
  it('invokes listeners and flush synchronously 1:1 on every frame without throttling', () => {
    const events: string[] = [];
    const mockCanvas = {
      clientWidth: 1440,
      clientHeight: 900,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900 }),
    } as unknown as HTMLCanvasElement;

    const listener = (rects?: readonly { x0: number; y0: number; x1: number; y1: number }[]) => {
      events.push(`listen:${rects?.length ?? 0}`);
    };
    const flush = () => {
      events.push('flush');
      liveBackdropState.syncFlushes += 1;
    };

    const startVersion = liveBackdropState.version;
    const startFlushes = liveBackdropState.syncFlushes;

    registerGlassBackdropCanvas(mockCanvas);
    liveBackdropState.listeners.add(listener);
    registerGlassBackdropFlush(flush);

    try {
      // Simulate 120 consecutive VSync frames (1 second at 120Hz)
      for (let i = 0; i < 120; i++) {
        notifyGlassBackdropChanged([{ x0: 10 + i, y0: 10, x1: 200 + i, y1: 180 }]);
      }

      assert.equal(liveBackdropState.version - startVersion, 120, 'every frame must increment version');
      assert.equal(
        liveBackdropState.syncFlushes - startFlushes,
        120,
        'every frame must flush synchronously with zero frame drops',
      );
      assert.equal(events.length, 240);
      assert.equal(events[0], 'listen:1');
      assert.equal(events[1], 'flush');
      assert.equal(events[238], 'listen:1');
      assert.equal(events[239], 'flush');
    } finally {
      liveBackdropState.listeners.delete(listener);
      registerGlassBackdropFlush(null);
      registerGlassBackdropCanvas(null);
    }
  });

  it('enforces bezel refraction, diagonal rimShine, chromatic dispersion, and zero mirror readbacks', () => {
    const light = getRelicGlassOptics('light');
    const dark = getRelicGlassOptics('dark');

    // Stable memoized references (prevents unnecessary React prop churn)
    assert.strictEqual(light, getRelicGlassOptics('light'));
    assert.strictEqual(dark, getRelicGlassOptics('dark'));

    for (const [name, optics] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      assert.equal(optics.bendMode, 'bezel', `${name}: must use convex bezel refraction`);
      assert.equal(optics.mirror, 0, `${name}: must disable mirror pass to avoid getImageData stalls`);
      assert.ok((optics.rimShine ?? 0) >= 0.55, `${name}: must enable crisp diagonal specular rimShine`);
      assert.ok((optics.dispersion ?? 0) >= 0.35, `${name}: must enable spectral chromatic dispersion`);
      assert.ok((optics.zoom ?? 1) > 1.0, `${name}: must include subtle convex lens zoom`);
      assert.ok((optics.saturation ?? 1) >= 1.35, `${name}: must boost refracted vibrancy`);
      assert.ok((optics.clearBlur ?? 0) > 0.8, `${name}: must use mipmapped optical diffusion`);
    }

    assert.ok(getRelicGlassTint('light') <= 0.4, 'light tint must remain translucent enough for vivid refraction');
    assert.ok(getRelicGlassTint('dark') <= 0.45, 'dark tint must remain translucent enough for vivid refraction');
  });
});
