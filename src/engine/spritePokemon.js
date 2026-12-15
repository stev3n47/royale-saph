// SpriteCollab Pokémon in the scene (assets/spriteCollab.js), with the species and view interface of
// engine/species.js, which partners and wild Pokémon use. Each is a lit card
// (spriteCard.js) showing its sheets' frames: standing, walking, attacking, hurt and fainting, each in eight
// facings. Cards always face the camera; where a Pokémon faces is which row of its sheet shows.
// A Mega Evolution shimmers in Mega colours: faintly when it has sprites of its own, strongly when it is drawn with
// its species' sprite.
import { Group } from 'three';
import { animTicks, onceColumn } from '../assets/animData.js';
import { openSpriteCollab } from '../assets/spriteCollab.js';
import { createCard } from './cards.js';
import { sheetTexture } from './spriteCard.js';
import { PPU, facing8Index, pmdColumn, pmdRow } from './spriteAnim.js';

const IDLE_SPEED = 0.25; // units per second
const WALK_REFERENCE = 2.2; // speed at which walk sheets play at their own pace
const RUN_RATE = 1.6;
/** How far past the edge of its octant a heading must go before the facing changes, so it doesn't flicker. */
const FACING_SLACK = 0.12;
const HOP_SECONDS = 0.28;
const SHRINK_SECONDS = 0.5;
/** The colours a Mega shimmers through, and how long each lasts. */
export const MEGA_AURA = [0xff5ad7, 0xffa43a, 0x5ae0ff];
const AURA_SECONDS = 0.45;
/** How strongly a Mega shimmers, low and high, with sprites of its own and with its species'. */
const AURA_DRAWN = [0.08, 0.18];
const AURA_STAND_IN = [0.3, 0.55];

/** The eight-way facing for a heading (a yaw; fronts face -z), kept at `current` while it is close enough. */
export function facingFor(heading, current = -1) {
  const fx = -Math.sin(heading);
  const fy = -Math.cos(heading);
  const next = facing8Index(fx, fy);
  if (current < 0 || next === current) return next;
  // The angle of `current`'s centre, in the same terms as facing8Index's atan2(vx, vy).
  const centre = (current * Math.PI) / 4;
  const angle = Math.atan2(fx, fy);
  const off = Math.abs(Math.atan2(Math.sin(angle - centre), Math.cos(angle - centre)));
  return off > Math.PI / 8 + FACING_SLACK ? next : current;
}

/** A species from openSpriteCollab().species(): the sheets' textures, made once and shared by its Pokémon. */
export function createSpriteSpecies(model) {
  const textures = new Map();
  const species = {
    id: model.id,
    dex: model.dex,
    name: model.name,
    credit: model.credit,
    sheets: model.sheets,
    body: model.body,
    /** The Mega form ('mega', 'mega-x', 'primal'...) it is, or null; standIn when drawn with its species' sprite. */
    mega: model.mega ?? null,
    standIn: Boolean(model.standIn),
    /** Body height in pixels: what scaleFor() measures against. */
    height: model.body.height,
    textureOf(sheet) {
      if (!textures.has(sheet.image)) textures.set(sheet.image, sheetTexture(sheet.image));
      return textures.get(sheet.image);
    },
    update() {},
    view: (options) => createSpritePokemonView(species, options),
    dispose() {
      for (const texture of textures.values()) texture.dispose();
      textures.clear();
    },
  };
  return species;
}

/**
 * One Pokémon. `scale` is world units per pixel (MODEL_SCALE is one texel); `yaw` its first
 * heading. update(dt, { speed, heading, run, turn }) picks its sheet and frame.
 */
export function createSpritePokemonView(species, { scale = 1 / PPU, seed = 1, yaw = 0 } = {}) {
  const size = scale * PPU; // card scale: 1 is a texel a pixel
  const card = createCard();
  card.mesh.name = species.id;
  const root = new Group();
  root.add(card.mesh);
  let random = seed >>> 0 || 1;
  const next = () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 4294967296;
  let ticks = Math.floor(next() * 600); // so Pokémon of one species don't breathe in step
  let facing = facingFor(yaw);
  let smoothed = 0;
  /** A sheet playing once: { role, ticks }, then back to standing or walking. */
  let action = null;
  let fainted = null; // seconds since fainting
  let hopFor = 0;
  let flinchFor = 0;
  let lastHeading = yaw;
  let shimmer = next() * AURA_SECONDS * MEGA_AURA.length;
  const [auraLow, auraHigh] = species.standIn ? AURA_STAND_IN : AURA_DRAWN;

  const sheet = (role) => species.sheets[role];

  function draw(role, column) {
    const s = sheet(role) ?? sheet('idle') ?? sheet('walk');
    if (!s) return;
    const col = Math.min(column, s.durations.length - 1);
    card.show(species.textureOf(s), s, col, pmdRow(s.rows, facing), { scale: size, foot: species.body.foot });
  }

  /** Plays `role` once if the species has it; false if not. */
  function play(role) {
    if (!sheet(role)) return false;
    action = { role, ticks: 0 };
    return true;
  }

  const view = {
    root,
    card,
    /** Height in world units: the body, as the camera sees it. */
    get height() {
      return card.top || (species.height / PPU) * size;
    },
    /** A little hop, as it comes out of its ball. */
    cry() {
      hopFor = HOP_SECONDS;
    },
    faint() {
      if (fainted !== null) return;
      fainted = 0;
      action = sheet('faint') ? { role: 'faint', ticks: 0 } : null;
    },
    /** Its move: the sheet for close or ranged moves, whichever it has; else a hop. */
    attack(melee = false) {
      if (fainted !== null) return;
      if (!(melee ? play('melee') || play('ranged') : play('ranged') || play('melee'))) hopFor = HOP_SECONDS;
    },
    /** Hit: it flinches and flashes white. */
    hurt() {
      if (fainted !== null) return;
      card.flash();
      if (!play('hurt')) flinchFor = HOP_SECONDS;
    },
    /** Whether it is flashing white from a hit, this frame. */
    get flashing() {
      return card.flashing;
    },
    /** Holds it white, 0 to 1, as it evolves. */
    glow(level) {
      card.glow(level);
    },
    update(dt, { speed = 0, heading = lastHeading, run = false, turn = false } = {}) {
      smoothed += (speed - smoothed) * Math.min(1, dt * 12);
      const moving = smoothed > IDLE_SPEED && fainted === null;
      if (moving || turn) {
        facing = facingFor(heading, facing);
        lastHeading = heading;
      }
      const step = dt * 60;
      ticks += step;
      if (action) {
        action.ticks += step;
        const s = sheet(action.role);
        if (!s) action = null;
        else if (action.ticks >= animTicks(s.durations) && action.role !== 'faint') action = null;
      }
      if (action) {
        const s = sheet(action.role);
        draw(action.role, onceColumn(s.durations, action.ticks));
      } else if (fainted !== null) {
        draw('hurt', sheet('hurt') ? sheet('hurt').durations.length - 1 : 0);
      } else if (moving) {
        const s = sheet('walk') ?? sheet('idle');
        if (s) draw('walk', pmdColumn(s.durations, ticks * Math.min(2, Math.max(0.7, smoothed / WALK_REFERENCE)) * (run ? RUN_RATE : 1)));
      } else {
        const s = sheet('idle') ?? sheet('walk');
        if (s) draw('idle', pmdColumn(s.durations, ticks));
      }
      if (fainted !== null) fainted += dt;
      if (species.mega) {
        // A colour a beat, brighter at its start: in steps, as pixel art does.
        shimmer += dt;
        const beat = shimmer / AURA_SECONDS;
        const into = beat - Math.floor(beat);
        card.aura(MEGA_AURA[Math.floor(beat) % MEGA_AURA.length], fainted === null ? (into < 0.5 ? auraHigh : auraLow) : 0);
      }
      card.tick(dt);
      hopFor = Math.max(0, hopFor - dt);
      flinchFor = Math.max(0, flinchFor - dt);
      const hop = Math.sin((hopFor / HOP_SECONDS) * Math.PI) * 0.2;
      card.mesh.position.y = hop;
      // A flinch without a sheet: knocked back a texel or two, away from where it faces.
      const knock = Math.sin((flinchFor / HOP_SECONDS) * Math.PI) * 0.08;
      card.mesh.position.x = Math.sin(lastHeading) * knock;
      card.mesh.position.z = Math.cos(lastHeading) * knock;
      // Fainted: a moment down, then it shrinks away, as into its ball.
      const gone = fainted === null ? 0 : Math.min(1, Math.max(0, (fainted - 0.6) / SHRINK_SECONDS));
      card.mesh.scale.setScalar(1 - gone);
    },
    dispose() {
      root.remove(card.mesh);
      card.dispose();
    },
  };
  draw('idle', 0);
  return view;
}

/** SpriteCollab as a Pokémon source for matches: openSpriteCollab() with its species builder. */
export function openSpritePokemon(options) {
  return { ...openSpriteCollab(options), build: createSpriteSpecies };
}
