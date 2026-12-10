#!/usr/bin/env node
// Validates public/assets/manifest.json against schema/manifest.schema.json
// (Draft 2020-12, Ajv default settings). With no manifest it prints
// "no manifest (ok)" and exits 0, so engine-only branches pass.
//
// Usage: node scripts/validate-manifest.mjs [manifest.json] [asset-root-dir]
// Plain Node ESM needs the .js extension: Ajv has no package "exports" map.
import Ajv2020 from 'ajv/dist/2020.js';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = resolve(process.argv[2] ?? join(repo, 'public/assets/manifest.json'));
const rootDir = process.argv[3] ? resolve(process.argv[3]) : process.argv[2] ? null : join(repo, 'public');

if (!existsSync(manifestPath)) {
  console.log('no manifest (ok)');
  process.exit(0);
}

const schema = JSON.parse(readFileSync(join(repo, 'schema/manifest.schema.json'), 'utf8'));
let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
} catch (err) {
  console.error(`✗ ${manifestPath} is not valid JSON: ${err.message}`);
  process.exit(1);
}

const validate = new Ajv2020({ allErrors: true }).compile(schema);
if (!validate(manifest)) {
  console.error(`✗ ${manifestPath} does not match the schema:`);
  for (const e of validate.errors) console.error(`  ${e.instancePath || '/'} ${e.message}${e.params ? ` ${JSON.stringify(e.params)}` : ''}`);
  process.exit(1);
}

// Not a schema rule, but worth knowing: local files the manifest points at that do not exist.
if (rootDir) {
  const sources = [];
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if ((key === 'src' || key === 'ogg' || key === 'm4a') && typeof value === 'string') sources.push(value);
        else walk(value);
      }
    }
  };
  walk(manifest);
  for (const value of Object.values(manifest.data ?? {})) sources.push(value);
  const missing = sources.filter((src) => !/^https:\/\//.test(src) && !existsSync(join(rootDir, manifest.assetsRoot, src)));
  if (missing.length) {
    console.warn(`! ${missing.length} local file(s) referenced by the manifest are missing (the game uses placeholders):`);
    for (const src of missing.slice(0, 20)) console.warn(`  ${manifest.assetsRoot}${src}`);
  }
}

console.log(`✓ ${manifestPath} is valid (schemaVersion ${manifest.schemaVersion}, ${manifest.trainers.length} trainers, ${manifest.pokemon.length} Pokémon)`);
