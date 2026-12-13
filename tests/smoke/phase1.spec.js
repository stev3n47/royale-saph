import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// 404s for assets that are missing on purpose are expected: the whole pack in the default run when the
// branch has none, one fixture file in the fixture run, and the Cobblemon bundle's index when
// `npm run cobblemon` has not been run. The remote extras (Polyfork models, Effekseer's sample effects,
// Cobblemon models from GitLab, which throttles shared addresses such as CI runners) have fallbacks, so an
// outage there must not fail CI; their reports are still checked below. Every other console error fails.
// The default build serves public/assets/ as it is on this branch: absent until the asset pack lands.
const HAS_PACK = existsSync(new URL('../../public/assets/manifest.json', import.meta.url));
// Builds carry the Cobblemon bundle when it has been fetched: then every model must load from it.
const HAS_BUNDLE = existsSync(new URL('../../.cache/cobblemon/site/index.json', import.meta.url));
const EXPECTED_MISSING = HAS_BUNDLE ? /\/royale-saph\/(assets|__fixtures__)\// : /\/royale-saph\/(assets\/|__fixtures__\/|cobblemon\/index\.json)/;
const REMOTE_EXTRAS = /^https:\/\/(polyfork\.dev|raw\.githubusercontent\.com|gitlab\.com)\//;

/** Number of distinct colours in a square around the centre of a PNG screenshot. */
async function centreColours(page, png, size = 64) {
  return page.evaluate(
    async ({ b64, size }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${b64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData((image.width - size) / 2, (image.height - size) / 2, size, size).data;
      const colours = new Set();
      for (let i = 0; i < data.length; i += 4) colours.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      return colours.size;
    },
    { b64: png.toString('base64'), size },
  );
}

/** Console errors and page errors, leaving out the expected 404s and remote outages. */
function collectErrors(page) {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location()?.url ?? '';
    if (message.text().startsWith('Failed to load resource') && (EXPECTED_MISSING.test(url) || REMOTE_EXTRAS.test(url))) return;
    errors.push(`${message.text()} (${url})`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

test('Quick Match starts a 24-trainer match', async ({ page }, testInfo) => {
  const fixture = testInfo.project.name === 'fixture';
  const errors = collectErrors(page);

  await page.goto('./?seed=1234');
  await page.click('#btn-quick-match');
  await page.locator('.trainer-grid .card').first().click();
  await page.click('#btn-start');
  await page.waitForTimeout(3000);

  const game = await page.evaluate(() => JSON.parse(JSON.stringify(window.__GAME__)));
  testInfo.annotations.push({ type: 'game', description: JSON.stringify(game) });
  expect(game.state).toBe('match');
  expect(game.alive).toBe(24);
  expect(game.tick).toBeGreaterThan(0);
  expect(game.pokemonModels).toBe('cobblemon');
  if (fixture) {
    expect(game.assetReport.manifest).toBe('ok');
    expect(game.assetReport.loaded).toBeGreaterThanOrEqual(1);
    expect(game.assetReport.fallbacks.length).toBeGreaterThanOrEqual(1);
  } else {
    expect(game.assetReport.manifest).toBe(HAS_PACK ? 'ok' : 'missing');
  }

  // Trainers: Cobblemon's 3D models when they loaded, sprites otherwise; from the bundle, always 3D.
  expect(game.cobblemon.source).toBe(HAS_BUNDLE ? 'bundle' : 'gitlab');
  expect(['3d', 'sprites']).toContain(game.trainers.style);
  if (HAS_BUNDLE) {
    expect(game.trainers).toEqual({ style: '3d', kinds: ['trainer', 'trainertall', 'trainershort', 'trainertiny', 'red'] });
    expect(game.cobblemon.pokemon).toBeGreaterThan(800);
  }
  // Props: loaded or fallen back to sprites, never left hanging.
  expect(['ok', 'partial', 'failed']).toContain(game.props.status);
  // Effects: the pixelfx bakes for match start, and the vendored Effekseer runtime started.
  expect(game.vfx.pixelfx.baked).toBeGreaterThanOrEqual(2);
  expect(game.vfx.pixelfx.failed).toEqual([]);
  await expect.poll(() => page.evaluate(() => window.__GAME__.vfx.effekseer.runtime), { timeout: 20_000 }).toBe('ok');
  await expect.poll(() => page.evaluate(() => window.__GAME__.vfx.effekseer.status), { timeout: 20_000 }).not.toBe('loading');
  // Pokémon: loaded or given up on, and if loaded, out with their trainers and wandering the island.
  await expect.poll(() => page.evaluate(() => window.__GAME__.partners.status), { timeout: 30_000 }).not.toBe('loading');
  if (await page.evaluate(() => window.__GAME__.partners.loaded > 0)) {
    await expect.poll(() => page.evaluate(() => window.__GAME__.partners.active), { timeout: 5_000 }).toBeGreaterThan(0);
  }
  if (HAS_BUNDLE) {
    expect(await page.evaluate(() => window.__GAME__.partners.status)).toBe('ok');
    await expect.poll(() => page.evaluate(() => window.__GAME__.partners.active), { timeout: 5_000 }).toBeGreaterThan(20);
    expect(await page.evaluate(() => window.__GAME__.partners.wild)).toBeGreaterThan(10);
  }
  const partners = await page.evaluate(() => window.__GAME__.partners);
  // A dodge roll kicks up dust.
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.__GAME__.vfx.pixelfx.active), { timeout: 5_000 }).toBeGreaterThan(0);

  testInfo.annotations.push({ type: 'vfx', description: JSON.stringify(await page.evaluate(() => window.__GAME__.vfx)) });
  testInfo.annotations.push({ type: 'partners', description: JSON.stringify(partners) });
  const png = await page.screenshot({ path: `test-results/phase1${fixture ? '-fixture' : ''}.png` });
  expect(await centreColours(page, png)).toBeGreaterThan(8);
  expect(errors).toEqual([]);
});

// The Pokémon 3D API set, chosen on the select screen: models from GitHub, decoded by the vendored Draco
// decoder. An outage at GitHub falls back to trainers alone; a decoder error fails.
test('the Pokémon 3D API models can be chosen instead', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'fixture', 'the default build covers it');
  const errors = collectErrors(page);
  await page.goto('./?seed=1234');
  await page.click('#btn-quick-match');
  await page.locator('.trainer-grid .card').first().click();
  await expect(page.locator('[data-models="cobblemon"]')).toHaveAttribute('aria-checked', 'true');
  await page.click('[data-models="pokemon3d"]');
  await page.click('#btn-start');
  await expect.poll(() => page.evaluate(() => window.__GAME__.state), { timeout: 20_000 }).toBe('match');
  expect(await page.evaluate(() => [window.__GAME__.pokemonModels, localStorage.getItem('royale-saph.pokemonModels')])).toEqual(['pokemon3d', 'pokemon3d']);

  await expect.poll(() => page.evaluate(() => window.__GAME__.partners.status), { timeout: 60_000 }).not.toBe('loading');
  const partners = await page.evaluate(() => window.__GAME__.partners);
  testInfo.annotations.push({ type: 'partners', description: JSON.stringify(partners) });
  if (partners.loaded > 0) {
    await expect.poll(() => page.evaluate(() => window.__GAME__.partners.active), { timeout: 5_000 }).toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});
