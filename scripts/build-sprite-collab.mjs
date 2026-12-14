#!/usr/bin/env node
// Writes src/assets/spriteCollabIndex.js and docs/SPRITE_CREDITS.md from PMDCollab/SpriteCollab
// (https://github.com/PMDCollab/SpriteCollab) at the commit pinned below: which species have walking and
// standing sprites and a portrait, their names, and who drew them. The tracker is over 10 MB, far too big to
// load in the game, so the game gets this short table instead. Run it again only to move to a newer commit.
//
//   node scripts/build-sprite-collab.mjs [--from=<folder with tracker.json and credit_names.txt>]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMIT = '92ea6d78ed54674d89304af604420f63179d57be';
const BASE = `https://raw.githubusercontent.com/PMDCollab/SpriteCollab/${COMMIT}/`;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/assets/spriteCollabIndex.js');
const CREDITS = join(ROOT, 'docs/SPRITE_CREDITS.md');
const from = process.argv.find((a) => a.startsWith('--from='))?.slice('--from='.length);

async function text(name) {
  if (from) return readFileSync(join(from, name), 'utf8');
  const response = await fetch(BASE + name);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response.text();
}

// The tracker spells some names for file systems: Nidoran_F, Farfetch_d, Mr_Mime.
const NAMES = {
  Nidoran_F: 'Nidoran♀',
  Nidoran_M: 'Nidoran♂',
  Farfetch_d: 'Farfetch’d',
  Sirfetch_d: 'Sirfetch’d',
  Mr_Mime: 'Mr. Mime',
  Mr_Rime: 'Mr. Rime',
  Mime_Jr_: 'Mime Jr.',
  Type_Null: 'Type: Null',
  Flabebe: 'Flabébé',
};
const HYPHENATED = /^(Ho_Oh|Porygon_Z|Jangmo_o|Hakamo_o|Kommo_o|Wo_Chien|Chien_Pao|Ting_Lu|Chi_Yu)$/;
const displayName = (raw) => NAMES[raw] ?? (HYPHENATED.test(raw) ? raw.replace('_', '-') : raw.replaceAll('_', ' '));
/** Ids in lower case, letters and digits only (bulbasaur, mrmime, nidoranf). */
const speciesId = (raw) => raw.toLowerCase().replace(/[^a-z0-9]/g, '');

const tracker = JSON.parse(await text('tracker.json'));
// credit_names.txt: a header, then Name, Discord and Contact, tab-separated.
const people = new Map();
const UNNAMED = { name: 'an unnamed SpriteCollab artist', contact: '' };
for (const line of (await text('credit_names.txt')).trim().split(/\r?\n/).slice(1)) {
  const [name, discord, contact = ''] = line.split('\t');
  // Some artists give no name; SpriteCollab then shows only their Discord id, which means nothing here.
  const person = name.trim() ? { name: name.trim(), contact: /^https?:\/\//.test(contact.trim()) ? contact.trim() : '' } : UNNAMED;
  if (name.trim()) people.set(name.trim(), person);
  if (discord?.trim()) people.set(discord.trim(), person);
}
const unknown = new Set();
const personOf = (key) => {
  const person = people.get(key);
  if (person) return person;
  unknown.add(key);
  return UNNAMED;
};

const species = [];
for (const [key, entry] of Object.entries(tracker)) {
  const dex = Number(key);
  if (!dex) continue; // 0000 is the placeholder
  const files = entry.sprite_files ?? {};
  // A key in sprite_files means the sheet exists; its value only says whether it is finished.
  if (!entry.sprite_complete || !('Walk' in files) || !('Idle' in files)) continue;
  if (!('Normal' in (entry.portrait_files ?? {}))) continue;
  species.push({
    dex,
    id: speciesId(entry.name),
    name: displayName(entry.name),
    sprite: personOf(entry.sprite_credit.primary),
    portrait: personOf(entry.portrait_credit.primary),
    others: [...(entry.sprite_credit.secondary ?? []), ...(entry.portrait_credit.secondary ?? [])].map(personOf),
  });
}
species.sort((a, b) => a.dex - b.dex);
const ids = new Set(species.map((s) => s.id));
if (ids.size !== species.length) throw new Error('two species share an id');

// Mega Evolutions and Primal Reversions, drawn as forms of species the game has: each with a portrait, and many
// with sprites of their own. A form with only a portrait borrows its species' sprites in the game.
const MEGA_FORMS = { Mega: 'mega', Mega_X: 'mega-x', Mega_Y: 'mega-y', Mega_Z: 'mega-z', Primal: 'primal' };
const byDex = new Map(species.map((s) => [s.dex, s]));
const megas = [];
for (const [key, entry] of Object.entries(tracker)) {
  if (!byDex.has(Number(key))) continue;
  for (const [folder, form] of Object.entries(entry.subgroups ?? {})) {
    const kind = MEGA_FORMS[form.name];
    if (!kind || !('Normal' in (form.portrait_files ?? {}))) continue;
    const files = form.sprite_files ?? {};
    const drawn = 'Walk' in files && 'Idle' in files;
    megas.push({
      dex: Number(key),
      form: kind,
      folder,
      sprite: drawn ? personOf(form.sprite_credit.primary) : null,
      portrait: personOf(form.portrait_credit.primary),
      others: [...(drawn ? form.sprite_credit.secondary ?? [] : []), ...(form.portrait_credit.secondary ?? [])].map(personOf),
    });
  }
}
megas.sort((a, b) => a.dex - b.dex || a.form.localeCompare(b.form));

const artists = [...new Set([...species, ...megas].flatMap((s) => [s.sprite?.name, s.portrait.name]).filter(Boolean))].sort((a, b) =>
  a.localeCompare(b),
);
const artistIndex = new Map(artists.map((name, i) => [name, i]));
// dex,name,sprite artist,portrait artist; the id follows from the name except where noted.
const rows = species.map((s) => [s.dex, s.name, artistIndex.get(s.sprite.name), artistIndex.get(s.portrait.name)].join(','));
const table = rows.join(';').match(/.{1,110}/g).map((line) => `  '${line.replaceAll("'", "\\'")}'`).join(' +\n');
const idExceptions = Object.fromEntries(species.filter((s) => speciesId(s.name) !== s.id).map((s) => [s.dex, s.id]));
// dex,form,folder,sprite artist (empty when only the portrait is drawn),portrait artist.
const megaRows = megas.map((m) => [m.dex, m.form, m.folder, m.sprite ? artistIndex.get(m.sprite.name) : '', artistIndex.get(m.portrait.name)].join(','));
const megaTable = megaRows.join(';').match(/.{1,110}/g).map((line) => `  '${line}'`).join(' +\n');

writeFileSync(
  OUT,
  `// Which Pokémon PMDCollab's SpriteCollab (https://github.com/PMDCollab/SpriteCollab) has walking and standing
// sprites and a portrait for, and who drew them. Generated by scripts/build-sprite-collab.mjs from its tracker at
// ${COMMIT.slice(0, 12)}; do not edit by hand. THREE-free.

/** The SpriteCollab commit every sheet and portrait loads from. */
export const SPRITE_COLLAB_COMMIT = '${COMMIT}';

/** Who drew the sprites and portraits (the primary credit of each), from credit_names.txt. */
export const ARTISTS = Object.freeze(${JSON.stringify(artists)});

/** dex,name,sprite artist,portrait artist per species, as indices into ARTISTS; species split by ';'. */
const TABLE =
${table};

/** Ids that do not follow from the name: lower case, letters and digits only. */
const IDS = ${JSON.stringify(idExceptions)};

/** Every species with sprites: { dex, id, name, spriteBy, portraitBy }, by National Dex number. */
export const SPRITE_COLLAB_SPECIES = Object.freeze(
  TABLE.split(';').map((row) => {
    const [dex, name, sprite, portrait] = row.split(',');
    const number = Number(dex);
    const id = IDS[number] ?? name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return Object.freeze({ dex: number, id, name, spriteBy: ARTISTS[Number(sprite)], portraitBy: ARTISTS[Number(portrait)] });
  }),
);

/**
 * Mega Evolutions and Primal Reversions as dex,form,folder,sprite artist,portrait artist, split by ';': the form is
 * 'mega', 'mega-x', 'mega-y', 'mega-z' or 'primal', in the species' sub-folder \`folder\`; the sprite artist is
 * empty where only the portrait is drawn.
 */
const MEGA_TABLE =
${megaTable};

const speciesByDex = new Map(SPRITE_COLLAB_SPECIES.map((s) => [s.dex, s]));
/** 'Mega Charizard X', 'Primal Kyogre'. */
const megaName = (name, form) => (form === 'primal' ? \`Primal \${name}\` : \`Mega \${name}\${form.length > 4 ? \` \${form.slice(-1).toUpperCase()}\` : ''}\`);

/**
 * Every Mega and Primal form SpriteCollab draws: { dex, form, folder, id, name, base, spriteBy, portraitBy }, where
 * \`base\` is its species' id, \`id\` is that and the form ('charizard-mega-x') and \`spriteBy\` is null when only its
 * portrait is drawn.
 */
export const SPRITE_COLLAB_MEGAS = Object.freeze(
  MEGA_TABLE.split(';').map((row) => {
    const [dex, form, folder, sprite, portrait] = row.split(',');
    const base = speciesByDex.get(Number(dex));
    return Object.freeze({
      dex: base.dex,
      form,
      folder,
      id: \`\${base.id}-\${form}\`,
      name: megaName(base.name, form),
      base: base.id,
      spriteBy: sprite === '' ? null : ARTISTS[Number(sprite)],
      portraitBy: ARTISTS[Number(portrait)],
    });
  }),
);
`,
);

// Everyone credited on the species the game can show, primary and secondary, sprites and portraits.
const everyone = new Map();
const credited = [...species, ...megas].map((s) => [s.sprite, s.portrait, ...s.others].filter(Boolean));
for (const people of credited) for (const p of people) if (p !== UNNAMED) everyone.set(p.name, p);
const unnamed = credited.some((people) => people.includes(UNNAMED));
const lines = [...everyone.values()]
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((p) => (p.contact ? `- [${p.name}](${p.contact})` : `- ${p.name}`));
writeFileSync(
  CREDITS,
  `# SpriteCollab credits

Pokémon sprites and portraits come from [PMDCollab's SpriteCollab](https://github.com/PMDCollab/SpriteCollab) at commit
\`${COMMIT.slice(0, 8)}\`, loaded at runtime and never stored in this repository. Sprites credited to CHUNSOFT are from
*Pokémon Mystery Dungeon* (Spike Chunsoft, The Pokémon Company, Nintendo); the rest are the community's work, shared
under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). The game shows each partner's artists on the
select screen and in the match; each species' full history is in \`sprite/NNNN/credits.txt\` and
\`portrait/NNNN/credits.txt\` in that repository.

Generated by \`scripts/build-sprite-collab.mjs\` for the ${species.length} species the game can show and their
${megas.length} Mega and Primal forms. Everyone credited on them, for a sprite or a portrait:

${lines.join('\n')}
${unnamed ? '\nand artists who gave SpriteCollab no public name.\n' : ''}`,
);
console.log(
  `${species.length} species, ${megas.length} Mega and Primal forms (${megas.filter((m) => m.sprite).length} with sprites), ` +
    `${artists.length} primary artists, ${everyone.size} credited in all`,
);
if (unknown.size) console.warn(`not in credit_names.txt: ${[...unknown].join(', ')}`);
