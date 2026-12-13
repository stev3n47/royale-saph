#!/usr/bin/env node
// Builds the Cobblemon bundle: every Pokémon model the game can show, plus the trainer models, from
// https://gitlab.com/cable-mc/cobblemon-assets (CC BY-NC 3.0, by the Cobblemon team) at the commit pinned in
// src/assets/cobblemon.js. It writes .cache/cobblemon/site/, which vite.config.js serves and copies into the
// build at cobblemon/, so players load the models from this site rather than from GitLab. Nothing here is
// committed: without the bundle, the game falls back to loading a few models from GitLab.
//
//   node scripts/fetch-cobblemon.mjs [--gens=1-4]     (default: every generation)
//
// Git fetches the commit's trees, then only the files the bundle uses, in one batch. A bundle that is
// already built for the pinned commit is kept; --force rebuilds it.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COBBLEMON, TRAINER_MODELS } from '../src/assets/cobblemon.js';
import { POKEMON_ROOT, describeSpecies, pickSpeciesFiles, pngSize } from '../src/assets/cobblemonCatalog.js';
import { parseAnimations } from '../src/engine/bedrock/animation.js';
import { bbmodelAnimations, bbmodelGeometry } from '../src/engine/bedrock/bbmodel.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache/cobblemon');
const REPO = join(CACHE, 'repo');
const SITE = join(CACHE, 'site');
const LICENSE = 'blockbench/pokemon/LICENSE';

const arg = process.argv.find((a) => a.startsWith('--gens='))?.slice('--gens='.length);
const gens = (() => {
  if (!arg || arg === 'all') return null;
  const [lo, hi = lo] = arg.split('-').map(Number);
  return new Set(Array.from({ length: hi - lo + 1 }, (_, i) => `gen${lo + i}`));
})();

const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'inherit'] });

const built = join(SITE, 'index.json');
if (!process.argv.includes('--force') && existsSync(built) && JSON.parse(readFileSync(built, 'utf8')).commit === COBBLEMON.commit) {
  console.log('Cobblemon bundle is up to date (--force rebuilds it).');
  process.exit(0);
}

function ensureCommit() {
  if (!existsSync(join(REPO, '.git'))) {
    mkdirSync(REPO, { recursive: true });
    git('init', '-q');
    git('remote', 'add', 'origin', `${COBBLEMON.repository}.git`);
    // A partial clone: blobs arrive only when a file is checked out.
    git('config', 'remote.origin.promisor', 'true');
    git('config', 'remote.origin.partialclonefilter', 'blob:none');
  }
  try {
    git('cat-file', '-e', `${COBBLEMON.commit}^{commit}`);
  } catch {
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', COBBLEMON.commit);
  }
}

/** Writes `paths` into the work tree. Their blobs come first, in one request, as git's own lazy fetch asks. */
function checkout(paths, blobs) {
  const oids = paths.map((path) => blobs.get(path)).filter(Boolean);
  execFileSync(
    'git',
    ['-C', REPO, '-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '-q', 'origin', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no', '--filter=blob:none', '--stdin'],
    { input: oids.join('\n'), stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const list = join(CACHE, 'paths.txt');
  writeFileSync(list, paths.join('\n'));
  git('checkout', '-q', COBBLEMON.commit, `--pathspec-from-file=${list}`);
}

const read = (path) => readFileSync(join(REPO, path));
const readJson = (path) => JSON.parse(read(path).toString('utf8'));
function write(path, data) {
  mkdirSync(dirname(join(SITE, path)), { recursive: true });
  writeFileSync(join(SITE, path), data);
}
function copy(path) {
  mkdirSync(dirname(join(SITE, path)), { recursive: true });
  copyFileSync(join(REPO, path), join(SITE, path));
}

ensureCommit();
// "<mode> blob <oid>\t<path>" for every file in the folders the bundle draws on.
const blobs = new Map(
  git('ls-tree', '-r', COBBLEMON.commit, '--', POKEMON_ROOT, 'blockbench/npcs/')
    .split('\n')
    .filter(Boolean)
    .map((line) => [line.slice(line.indexOf('\t') + 1), line.split(/\s+/)[2]]),
);
const tree = [...blobs.keys()];

// Species folders: blockbench/pokemon/<gen>/<dex>_<name>/<file>
const folders = new Map();
for (const path of tree) {
  const parts = path.slice(POKEMON_ROOT.length).split('/');
  if (parts.length < 3 || !/^gen\d+$/.test(parts[0]) || (gens && !gens.has(parts[0]))) continue;
  const folder = `${parts[0]}/${parts[1]}`;
  if (!folders.has(folder)) folders.set(folder, []);
  folders.get(folder).push(parts.slice(2).join('/'));
}
const candidates = [...folders].map(([folder, files]) => pickSpeciesFiles(folder, files)).filter(Boolean);
const speciesFiles = (entry) => [entry.geo, entry.animation, entry.texture, ...(entry.layers ?? []).flatMap((l) => l.frames)].map((f) => entry.dir + f);
const trainerFiles = Object.values(TRAINER_MODELS).flatMap((t) => [t.bbmodel, t.texture].filter(Boolean));

console.log(`Cobblemon ${COBBLEMON.commit.slice(0, 8)}: ${candidates.length} species folders${gens ? ` in ${[...gens].join(', ')}` : ''}; fetching files…`);
checkout([...candidates.flatMap(speciesFiles), ...trainerFiles, LICENSE], blobs);

rmSync(SITE, { recursive: true, force: true });
mkdirSync(SITE, { recursive: true });
copyFileSync(join(REPO, LICENSE), join(SITE, 'LICENSE'));

const pokemon = [];
const skipped = [];
for (const entry of candidates) {
  try {
    const geo = readJson(entry.dir + entry.geo)['minecraft:geometry']?.[0];
    if (!geo?.bones) throw new Error('not a Bedrock 1.12+ geometry file');
    const animations = parseAnimations(readJson(entry.dir + entry.animation));
    const info = describeSpecies(geo, animations, pngSize(read(entry.dir + entry.texture)));
    for (const path of speciesFiles(entry)) copy(path);
    pokemon.push({ ...entry, gen: Number(entry.dir.split('/')[2].slice(3)), ...info });
  } catch (err) {
    skipped.push({ id: entry.id, reason: err.message });
  }
}
pokemon.sort((a, b) => a.dex - b.dex || a.id.localeCompare(b.id));

// Trainers: Blockbench projects, converted here to Bedrock files the game reads directly.
const trainers = [];
for (const [id, def] of Object.entries(TRAINER_MODELS)) {
  const project = readJson(def.bbmodel);
  const animations = bbmodelAnimations(project);
  if (def.animationPrefix) {
    animations.animations = Object.fromEntries(Object.entries(animations.animations).filter(([name]) => name.startsWith(def.animationPrefix)));
  }
  const geo = `converted/npcs/${id}.geo.json`;
  const animation = `converted/npcs/${id}.animation.json`;
  write(geo, JSON.stringify(bbmodelGeometry(project, id)));
  write(animation, JSON.stringify(animations));
  if (def.texture) copy(def.texture);
  trainers.push({ id, geo, animation, ...(def.texture ? { texture: def.texture } : {}) });
}

const index = { commit: COBBLEMON.commit, repository: COBBLEMON.repository, license: COBBLEMON.license, pokemon, trainers, skipped };
write('index.json', JSON.stringify(index));

const bytes = (path) => (statSync(path).isDirectory() ? readdirSync(path).reduce((sum, name) => sum + bytes(join(path, name)), 0) : statSync(path).size);
console.log(`Wrote ${pokemon.length} Pokémon and ${trainers.length} trainers to .cache/cobblemon/site (${(bytes(SITE) / 1e6).toFixed(1)} MB); skipped ${skipped.length}.`);
for (const { id, reason } of skipped.slice(0, 12)) console.log(`  skipped ${id}: ${reason}`);
if (skipped.length > 12) console.log(`  … and ${skipped.length - 12} more (see index.json)`);
