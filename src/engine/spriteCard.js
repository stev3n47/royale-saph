// A lit card for SpriteCollab-style sprites (engine/spritePokemon.js, engine/spriteTrainers.js): one quad per
// trainer or Pokémon, standing on its feet, showing one frame of one sheet at a time. Its UVs and size live in its
// own geometry, so a sheet's texture is shared by everyone drawing it. Lit from above like the scene's other
// billboards, alpha-tested, and casting shadows in its silhouette.
//
// Frames are drawn centred on the creature: the card is placed so the sheet's foot line (spriteSheets.js bodyOf())
// is on the ground. The camera looks down at 45 degrees, so cards are stretched by sqrt(2) upwards to keep their
// pixels square on screen, as in pokemon-arena's HD-2D view.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  FrontSide,
  Mesh,
  MeshDepthMaterial,
  MeshLambertMaterial,
  RGBADepthPacking,
  Texture,
} from 'three';
import { configurePixelTexture } from '../assets/pixelTexture.js';
import { DEFAULT_PITCH } from './camera.js';
import { PPU } from './spriteAnim.js';

/** How much taller a card is than its texels, so a 45-degree camera sees them square. */
export const CARD_STRETCH = 1 / Math.cos((DEFAULT_PITCH * Math.PI) / 180);
/** Seconds a hit flashes a card white: two blinks, as the games do. */
export const FLASH_SECONDS = 0.2;
/**
 * How bright the flash's white is. The sprite's own colour is turned down while it shows, so the card is a flat
 * silhouette just under the bloom's threshold: a crisp white shape, not a glowing blob.
 */
const FLASH_WHITE = 0.6;
/** An evolution's white: brighter than a hit's, as it holds for a second while the shapes swap. */
const GLOW_WHITE = 0.85;
/** A hair inside each frame, so nearest filtering never picks up a neighbour's edge. */
const INSET = 0.02;

/** A pixel-art texture for a sheet's image; the caller owns it (one per sheet, shared by every card). */
export function sheetTexture(image) {
  return configurePixelTexture(new Texture(image));
}

/** A quad's geometry: four corners, UVs set per frame, normals tipped up so it takes light from above. */
function cardGeometry() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(8), 2));
  const normals = new Float32Array(12);
  for (let i = 0; i < 12; i += 3) {
    normals[i + 1] = Math.SQRT1_2;
    normals[i + 2] = Math.SQRT1_2;
  }
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}

/**
 * Corners (x, y) and UVs (u, v) of frame (`column`, `row`) of `sheet` ({ frameWidth, frameHeight, rows, image }):
 * the card `scale` times its texel size, its foot line `foot` pixels below the frame's centre at y = 0. Row 0 is
 * the top of the sheet; textures keep flipY, so v runs up from the bottom.
 */
export function cardFrame(sheet, column, row, { scale = 1, foot = 0, stretch = CARD_STRETCH } = {}) {
  const { frameWidth: fw, frameHeight: fh } = sheet;
  const width = sheet.image.naturalWidth || sheet.image.width;
  const height = sheet.image.naturalHeight || sheet.image.height;
  const w = (fw / PPU) * scale;
  const h = (fh / PPU) * scale * stretch;
  const bottom = -((fh / 2 - foot) / PPU) * scale * stretch;
  const u0 = (column * fw + INSET) / width;
  const u1 = ((column + 1) * fw - INSET) / width;
  const v1 = 1 - (row * fh + INSET) / height;
  const v0 = 1 - ((row + 1) * fh - INSET) / height;
  return {
    positions: [-w / 2, bottom, 0, w / 2, bottom, 0, w / 2, bottom + h, 0, -w / 2, bottom + h, 0],
    uvs: [u0, v0, u1, v0, u1, v1, u0, v1],
    width: w,
    top: bottom + h,
  };
}

/**
 * How white a card is `t` seconds into a hit-flash of `seconds`: full, off, full, off, in whole steps, so the
 * sprite reads as a solid silhouette and never as a washed-out tint.
 */
export function flashLevel(t, seconds = FLASH_SECONDS) {
  if (t < 0 || t >= seconds) return 0;
  return Math.floor((t / seconds) * 4) % 2 === 0 ? 1 : 0;
}

/**
 * The hit-flash, held glow and faint aura of a card's `material` (a lit material with an emissive colour): what
 * every kind of card does with them. `flash()` blinks it white and `tick(dt)` runs the blink; `glow(level)` holds
 * it white, 0 to 1; `aura(colour, level)` lights it faintly in a colour, under any white.
 */
export function cardFlash(material) {
  // The flash is emissive white over the sprite's own pixels: the cut-out keeps its outline.
  material.emissive = new Color(0xffffff);
  material.emissiveIntensity = 0;
  const base = material.color.clone();
  const white = new Color(0xffffff);
  const auraColour = new Color(0xffffff);
  let blink = 0; // the hit-flash's level this frame
  let held = 0; // white held by glow()
  let auraLevel = 0; // the faint colour of aura()
  let flashAt = -1; // seconds into the current flash, or -1
  let fresh = false; // flashed since the last tick: the next frame is white, however long it is
  const setFlash = (level) => {
    blink = level;
    const whiteness = Math.max(blink, held);
    if (whiteness > 0 || auraLevel <= 0) {
      material.emissive.copy(white);
      material.emissiveIntensity = Math.max(blink * FLASH_WHITE, held * GLOW_WHITE);
    } else {
      material.emissive.copy(auraColour);
      material.emissiveIntensity = auraLevel;
    }
    material.color.copy(base).multiplyScalar(1 - whiteness * 0.96);
  };
  return {
    /** Starts a hit-flash, from the top if one is running. */
    flash() {
      flashAt = 0;
      fresh = true;
      setFlash(1);
    },
    /** Whether the card is flashing white this frame, from a hit or a glow. */
    get flashing() {
      return blink > 0 || held > 0;
    },
    /** Holds the card white at `level`, 0 (its own colours) to 1 (a white silhouette), over any hit-flash. */
    glow(level) {
      held = Math.min(1, Math.max(0, level));
      setFlash(blink);
    },
    /** Lights the card faintly in `colour` at `level` (0 for none), wherever it isn't flashing or glowing white. */
    aura(colour, level) {
      auraColour.set(colour);
      auraLevel = Math.max(0, level);
      setFlash(blink);
    },
    tick(dt) {
      if (flashAt < 0) return;
      // On a slow device a frame can outlast the whole flash: the first frame after a hit always shows it.
      if (fresh) {
        fresh = false;
        return;
      }
      flashAt += dt;
      setFlash(flashLevel(flashAt));
      if (flashAt >= FLASH_SECONDS) flashAt = -1;
    },
  };
}

/**
 * One card. `show(texture, sheet, column, row, { scale, foot })` sets its frame; `flash()` blinks it white and
 * `tick(dt)` runs the blink; `glow(level)` holds it white, 0 to 1, as an evolution does; `aura(colour, level)` lights
 * it faintly in a colour, under any white; `mesh` goes in the scene.
 */
export function createSpriteCard({ tint = null } = {}) {
  const geometry = cardGeometry();
  const material = new MeshLambertMaterial({ alphaTest: 0.5, side: FrontSide });
  material.shadowSide = DoubleSide; // a front-facing card turned from the light would cast nothing
  if (tint) material.color = new Color(tint);
  const flash = cardFlash(material);
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, alphaTest: 0.5, side: DoubleSide });
  const mesh = new Mesh(geometry, material);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false; // the bounds change with every frame
  mesh.visible = false; // until it has a frame
  let shown = null;
  let shownKey = '';

  return {
    mesh,
    material,
    /** World height of the frame shown, from the ground up. */
    top: 0,
    show(texture, sheet, column, row, { scale = 1, foot = 0 } = {}) {
      const key = `${column},${row},${scale},${foot}`;
      if (sheet === shown && key === shownKey) return;
      if (material.map !== texture) {
        const first = !material.map;
        material.map = texture;
        depth.map = texture;
        if (first) {
          material.needsUpdate = true;
          depth.needsUpdate = true;
        }
      }
      const frame = cardFrame(sheet, column, row, { scale, foot });
      geometry.attributes.position.array.set(frame.positions);
      geometry.attributes.uv.array.set(frame.uvs);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.uv.needsUpdate = true;
      this.top = frame.top;
      shown = sheet;
      shownKey = key;
      mesh.visible = true;
    },
    flash: () => flash.flash(),
    get flashing() {
      return flash.flashing;
    },
    glow: (level) => flash.glow(level),
    aura: (colour, level) => flash.aura(colour, level),
    tick: (dt) => flash.tick(dt),
    dispose() {
      geometry.dispose();
      material.dispose();
      depth.dispose();
    },
  };
}
