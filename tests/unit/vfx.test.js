import { PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EFFEKSEER_BASE, EFFEKSEER_EFFECTS, GALLERY, PIXEL_EFFECTS, PREBAKED } from '../../src/engine/vfx/catalog.js';
import { createEffekseerLayer } from '../../src/engine/vfx/effekseer.js';
import { MAX_ATLAS, atlasLayout, bakePixelFx } from '../../src/engine/vfx/pixelBake.js';
import { MAX_ACTIVE } from '../../src/engine/vfx/spriteFx.js';
import { createVfx } from '../../src/engine/vfx/vfx.js';

// A 4x2 pixelfx-style effect with two frames: frame 0 has a half-transparent red pixel at (0, 0) and pure
// red glow at (1, 0); frame 1 has a solid green pixel at (3, 1). Colours are pixelfx's ABGR words.
const tiny = {
  meta: { name: 'tiny', size: [4, 2], origin: [0, 0], duration: 0.1, fps: 10 },
  draw(p, t) {
    if (t === 0) {
      p.put(0, 0, 0x800000ff);
      p.add(1, 0, 0x000000ff);
    } else {
      p.put(3, 1, 0xff00ff00);
    }
  },
};

/** RGBA of frame-local pixel (x, y) in a baked atlas (rows bottom-up, as WebGL reads them). */
function texel(baked, frame, x, y) {
  const cellX = (frame % baked.cols) * baked.width;
  const cellY = Math.floor(frame / baked.cols) * baked.height;
  const i = ((baked.atlasHeight - 1 - (cellY + y)) * baked.atlasWidth + cellX + x) * 4;
  return [...baked.data.subarray(i, i + 4)];
}

describe('pixelfx baking', () => {
  it('lays frames out roughly square and inside the GPU limit', () => {
    expect(atlasLayout(1, 32, 32)).toEqual({ cols: 1, rows: 1 });
    expect(atlasLayout(16, 32, 32)).toEqual({ cols: 4, rows: 4 });
    const wide = atlasLayout(60, 400, 50);
    expect(wide.cols * 400).toBeLessThanOrEqual(MAX_ATLAS);
    expect(wide.cols * wide.rows).toBeGreaterThanOrEqual(60);
    expect(() => atlasLayout(1000, 512, 512)).toThrow(/exceed/);
  });

  it('stores colour premultiplied with glow added, frame 0 at the top of the atlas', () => {
    const baked = bakePixelFx(tiny);
    expect(baked).toMatchObject({ width: 4, height: 2, frames: 2, cols: 1, rows: 2, atlasWidth: 4, atlasHeight: 4, fps: 10 });
    expect(texel(baked, 0, 0, 0)).toEqual([128, 0, 0, 128]); // 255 red at alpha 128
    expect(texel(baked, 0, 1, 0)).toEqual([255, 0, 0, 0]); // glow only: adds light, hides nothing
    expect(texel(baked, 0, 3, 1)).toEqual([0, 0, 0, 0]);
    expect(texel(baked, 1, 3, 1)).toEqual([0, 255, 0, 255]);
    // Frame 0's first line is the atlas's top line, which is the last row in WebGL's bottom-up order.
    expect([...baked.data.subarray(12 * 4, 12 * 4 + 4)]).toEqual([128, 0, 0, 128]);
  });

  it('applies the light option once (pixelfx scales glow while painting)', () => {
    expect(texel(bakePixelFx(tiny, { light: 0.5 }), 0, 1, 0)).toEqual([127, 0, 0, 0]);
  });

  it('bakes the same pixels for the same seed, and others for another', () => {
    const { mod, options } = PIXEL_EFFECTS.rollDust;
    const a = bakePixelFx(mod, options);
    expect(bakePixelFx(mod, options).data).toEqual(a.data);
    expect(bakePixelFx(mod, { ...options, seed: options.seed + 1 }).data).not.toEqual(a.data);
  });

  it('leaves out dropped colours but keeps their glow', () => {
    const baked = bakePixelFx(tiny, {}, { drop: ['#00ff00'] });
    expect(texel(baked, 1, 3, 1)).toEqual([0, 0, 0, 0]);
    expect(texel(baked, 0, 0, 0)).toEqual([128, 0, 0, 128]);
    expect(texel(baked, 0, 1, 0)).toEqual([255, 0, 0, 0]);
  });

  it("bakes the roll's dust without the landing's soot-black dent and cracks", () => {
    const { mod, options, drop } = PIXEL_EFFECTS.rollDust;
    const dark = (baked) => {
      let n = 0;
      for (let i = 0; i < baked.data.length; i += 4) if (baked.data[i + 3] > 128 && baked.data[i] + baked.data[i + 1] + baked.data[i + 2] < 120) n++;
      return n;
    };
    expect(dark(bakePixelFx(mod, options))).toBeGreaterThan(1000);
    expect(dark(bakePixelFx(mod, options, { drop }))).toBe(0);
  });

  it('can lower the bake rate', () => {
    const { mod } = PIXEL_EFFECTS.splash;
    const full = bakePixelFx(mod, {}, { fps: 30 });
    const low = bakePixelFx(mod, {}, { fps: 15 });
    expect(low.fps).toBe(15);
    expect(low.frames).toBeLessThan(full.frames);
  });
});

describe('effect catalog', () => {
  it('bakes every pixel effect into an atlas modest GPUs can hold', () => {
    for (const [name, def] of Object.entries(PIXEL_EFFECTS)) {
      const baked = bakePixelFx(def.mod, def.options, { fps: def.fps, drop: def.drop });
      expect(baked.atlasWidth, name).toBeLessThanOrEqual(2048);
      expect(baked.atlasHeight, name).toBeLessThanOrEqual(2048);
      expect(baked.data.some((v, i) => i % 4 === 3 && v > 0), `${name} draws something`).toBe(true);
    }
  });

  it('leaves out effects drawn on pixelfx’s stand-in character', () => {
    for (const [name, def] of Object.entries(PIXEL_EFFECTS)) expect(def.mod.meta.onBody, name).toBeFalsy();
  });

  it('lists every effect once in the gallery, with no name in both engines', () => {
    const pixel = Object.keys(PIXEL_EFFECTS);
    const efk = Object.keys(EFFEKSEER_EFFECTS);
    expect(pixel.filter((name) => efk.includes(name))).toEqual([]);
    expect(GALLERY).toEqual([...pixel, ...efk]);
    for (const name of PREBAKED) expect(pixel).toContain(name);
  });

  it('loads Effekseer samples from a pinned commit', () => {
    expect(EFFEKSEER_BASE).toMatch(/^https:\/\/raw\.githubusercontent\.com\/effekseer\/EffekseerForWebGL\/[0-9a-f]{40}\//);
    for (const def of Object.values(EFFEKSEER_EFFECTS)) expect(def.src).toMatch(/^[\w-]+\.efkefc$/);
  });
});

/** An Effekseer runtime stand-in: effects whose file name contains "bad" fail to load. */
function fakeRuntime() {
  const calls = [];
  const handle = { setRandomSeed: vi.fn(), setScale: vi.fn() };
  const context = {
    init: vi.fn(),
    setRestorationOfStatesFlag: vi.fn(),
    loadEffect(path, scale, onload, onerror) {
      const effect = { path, scale };
      queueMicrotask(() => (path.includes('bad') ? onerror('not found', path) : onload()));
      return effect;
    },
    play: vi.fn((effect, x, y, z) => {
      calls.push([effect.path, x, y, z]);
      return handle;
    }),
    update: vi.fn(),
    setProjectionMatrix: vi.fn(),
    setCameraMatrix: vi.fn(),
    draw: vi.fn(),
    stopAll: vi.fn(),
    releaseEffect: vi.fn(),
  };
  const runtime = { createContext: () => context, releaseContext: vi.fn() };
  return { runtime, context, handle, calls };
}

const fakeRenderer = () => ({ getContext: () => ({}), resetState: vi.fn(), setRenderTarget: vi.fn() });

describe('Effekseer layer', () => {
  it('loads what it can, reports the rest, and plays at world positions', async () => {
    const { runtime, context, handle, calls } = fakeRuntime();
    const renderer = fakeRenderer();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const layer = createEffekseerLayer(renderer, {
      effects: { glow: { src: 'Light.efkefc', scale: 0.25 }, broken: { src: 'bad.efkefc' } },
      effectBase: 'https://example.test/',
      loadRuntime: () => Promise.resolve(runtime),
    });
    expect(layer.report.status).toBe('loading');
    expect(layer.play('glow', 1, 2, 3)).toBeNull(); // not loaded yet
    await layer.ready;
    warn.mockRestore();
    expect(layer.report).toEqual({ status: 'ok', runtime: 'ok', loaded: 1, failed: ['broken'] });
    expect(context.setRestorationOfStatesFlag).toHaveBeenCalledWith(false);
    expect(layer.play('glow', 1, 2, 3, { scale: 2, seed: 7 })).toBe(handle);
    expect(calls).toEqual([['https://example.test/Light.efkefc', 1, 2, 3]]);
    expect(handle.setScale).toHaveBeenCalledWith(2, 2, 2);
    expect(handle.setRandomSeed).toHaveBeenCalledWith(7);
    expect(layer.play('broken', 0, 0, 0)).toBeNull();

    layer.update(0.5);
    expect(context.update).toHaveBeenCalledWith(30); // Effekseer counts 60 fps frames
    const camera = new PerspectiveCamera();
    const target = {};
    layer.draw(camera, target);
    expect(renderer.setRenderTarget).toHaveBeenCalledWith(target);
    expect(context.draw).toHaveBeenCalledTimes(1);
    layer.dispose();
    expect(runtime.releaseContext).toHaveBeenCalledWith(context);
  });

  it('turns itself off when the runtime cannot start', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const layer = createEffekseerLayer(fakeRenderer(), {
      effects: { glow: { src: 'Light.efkefc' } },
      effectBase: '',
      loadRuntime: () => Promise.reject(new Error('no wasm')),
    });
    await layer.ready;
    warn.mockRestore();
    expect(layer.report).toMatchObject({ status: 'failed', runtime: 'failed' });
    expect(layer.play('glow', 0, 0, 0)).toBeNull();
    expect(() => layer.draw(new PerspectiveCamera(), null)).not.toThrow();
  });
});

describe('vfx routing', () => {
  function setup({ effekseer = true } = {}) {
    const scene = new Scene();
    const efk = { report: { status: 'ok', loaded: 6, failed: [] }, ready: Promise.resolve(), play: vi.fn(() => ({})), update: vi.fn(), draw: vi.fn(), dispose: vi.fn() };
    const vfx = createVfx({ renderer: {}, scene, camera: new PerspectiveCamera(), effekseer, createLayer: () => efk });
    return { scene, efk, vfx, sprites: scene.getObjectByName('spriteFx') };
  }

  it('prebakes the common effects and plays pixel effects as sprites', () => {
    const { vfx, sprites } = setup();
    expect(vfx.report.pixelfx.baked).toBe(PREBAKED.length);
    expect(vfx.play('zap', 3, 4)).toBe(true);
    expect(vfx.report.pixelfx.baked).toBe(PREBAKED.length + 1); // baked on first use
    vfx.update(0, 0);
    expect(vfx.report.pixelfx.active).toBe(1);
    const mesh = sprites.children.find((child) => child.visible);
    expect(mesh.position.x).toBeCloseTo(3);
    expect(mesh.position.z).toBeGreaterThanOrEqual(4); // shifted toward the camera by its lift
    vfx.update(10, 0); // long past its last frame
    expect(vfx.report.pixelfx.active).toBe(0);
    vfx.dispose();
  });

  it('sends Effekseer names to the Effekseer layer, sim (x, y) to world (x, height, y)', () => {
    const { vfx, efk } = setup();
    expect(vfx.pass).not.toBeNull();
    expect(vfx.play('aura', 5, 6, { height: 0.5 })).toBe(true);
    expect(efk.play).toHaveBeenCalledWith('aura', 5, 0.5, 6, { height: 0.5 });
    vfx.drawDirect();
    expect(efk.draw).toHaveBeenCalledWith(expect.anything(), null);
    expect(vfx.play('no-such-effect', 0, 0)).toBe(false);
  });

  it('plays only pixel effects on the low tier', () => {
    const { vfx } = setup({ effekseer: false });
    expect(vfx.pass).toBeNull();
    expect(vfx.report.effekseer.status).toBe('off');
    expect(vfx.play('aura', 0, 0)).toBe(false);
    expect(vfx.play('poof', 0, 0)).toBe(true);
  });

  it('kicks up dust behind a roll, mirrored for rolls to the left', () => {
    const { vfx, sprites } = setup();
    vfx.handle([
      { type: 'roll', id: 0, x: 1, y: 1, dirX: 1, dirY: 0 },
      { type: 'roll', id: 1, x: 9, y: 9, dirX: -1, dirY: 0 },
      { type: 'unknown' },
    ]);
    vfx.update(0, 0);
    expect(vfx.report.pixelfx.active).toBe(2);
    const repeats = sprites.children.filter((child) => child.visible).map((child) => Math.sign(child.material.map.repeat.x));
    expect(repeats.sort()).toEqual([-1, 1]);
  });

  it(`keeps at most ${MAX_ACTIVE} sprite effects alive`, () => {
    const { vfx } = setup();
    for (let i = 0; i < MAX_ACTIVE + 10; i++) vfx.play('hitSpark', i, 0);
    vfx.update(0, 0);
    expect(vfx.report.pixelfx.active).toBe(MAX_ACTIVE);
  });

  it('walks the debug gallery in order', () => {
    const { vfx } = setup();
    expect(GALLERY.map(() => vfx.playNext(0, 0).name)).toEqual(GALLERY);
  });
});
