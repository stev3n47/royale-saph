import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// 404s for assets that are missing on purpose are expected: the whole pack in the default run when the
// branch has none, one fixture file in the fixture run, and the Cobblemon bundle's index when
// `npm run cobblemon` has not been run. The remote extras (Polyfork models, Effekseer's sample effects, the
// sprites, art and models from GitHub and Cobblemon models from GitLab, which throttle shared addresses such as
// CI runners) have fallbacks, so an outage there must not fail CI; their reports are still checked below.
// Every other console error fails.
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

// The default look: SpriteCollab's Pokémon and Gen 4 trainers on the HGSS island, all from GitHub. An outage
// there leaves the procedural trainers alone on the island made in code; that must not fail CI.
test('Quick Match starts a 24-trainer match', async ({ page }, testInfo) => {
  const fixture = testInfo.project.name === 'fixture';
  const errors = collectErrors(page);

  await page.goto('./?seed=1234');
  await page.click('#btn-quick-match');
  await expect(page.locator('[data-models="sprites"]')).toHaveAttribute('aria-checked', 'true');
  // Cobblemon's look is only offered with ?pokemon=cobblemon.
  await expect(page.locator('[data-models="cobblemon"]')).toHaveCount(0);
  await page.locator('.trainer-grid .card').first().click();
  await page.click('#btn-start');
  await page.waitForTimeout(3000);

  const game = await page.evaluate(() => JSON.parse(JSON.stringify(window.__GAME__)));
  testInfo.annotations.push({ type: 'game', description: JSON.stringify(game) });
  expect(game.state).toBe('match');
  expect(game.alive).toBe(24);
  expect(game.tick).toBeGreaterThan(0);
  // Full health, the storm waiting for its first shrink, and the match still on.
  expect(game.hp).toBe(100);
  expect(game.storm).toMatchObject({ enabled: true, phase: 0, stage: 'wait' });
  expect(game.result).toBeNull();
  await expect(page.getByTestId('health')).toBeVisible();
  await expect(page.getByTestId('storm-timer')).toContainText('Storm closes in');
  expect(game.pokemonModels).toBe('sprites');
  expect(game.look).toBe('sprites');
  if (fixture) {
    expect(game.assetReport.manifest).toBe('ok');
    expect(game.assetReport.loaded).toBeGreaterThanOrEqual(1);
    expect(game.assetReport.fallbacks.length).toBeGreaterThanOrEqual(1);
  } else {
    expect(game.assetReport.manifest).toBe(HAS_PACK ? 'ok' : 'missing');
  }

  // The Gen 4 trainers, the HGSS island and its buildings: loaded or fallen back, never left hanging.
  expect(['sprites', 'fallback']).toContain(game.trainers.style);
  if (game.trainers.style === 'sprites') {
    expect(game.selection.trainerId).toBe('sprite-kai');
    expect(game.trainers.kinds.length).toBeGreaterThanOrEqual(9);
  }
  expect(['ok', 'failed']).toContain(game.hgss.island);
  expect(['ok', 'partial', 'failed']).toContain(game.hgss.buildings.status);
  // SpriteCollab's portrait of your partner beside its move, with its artists' credit.
  await expect(page.locator('.hud-move-portrait')).toHaveAttribute('src', /raw\.githubusercontent\.com\/PMDCollab\/SpriteCollab\//);
  await expect(page.getByTestId('move')).toHaveAttribute('title', /SpriteCollab/);
  // Props and the game-style look's houses load at boot too, for that look.
  expect(['ok', 'partial', 'failed']).toContain(game.props.status);
  expect(['ok', 'partial', 'failed']).toContain(game.houses.status);
  // Houses you can enter, with loot in them.
  expect(game.loot.rooms).toBeGreaterThan(0);
  expect(game.loot.items).toBeGreaterThanOrEqual(game.loot.rooms * 2);
  expect(game.loot.left).toBeLessThanOrEqual(game.loot.items);
  // Effects: the pixelfx bakes for match start, and the vendored Effekseer runtime started.
  expect(game.vfx.pixelfx.baked).toBeGreaterThanOrEqual(3);
  expect(game.vfx.pixelfx.failed).toEqual([]);
  await expect.poll(() => page.evaluate(() => window.__GAME__.vfx.effekseer.runtime), { timeout: 20_000 }).toBe('ok');
  await expect.poll(() => page.evaluate(() => window.__GAME__.vfx.effekseer.status), { timeout: 20_000 }).not.toBe('loading');
  // Pokémon: loaded or given up on, and if loaded, out with their trainers and wandering the island.
  await expect.poll(() => page.evaluate(() => window.__GAME__.partners.status), { timeout: 60_000 }).not.toBe('loading');
  if (await page.evaluate(() => window.__GAME__.partners.loaded > 0)) {
    await expect.poll(() => page.evaluate(() => window.__GAME__.partners.active), { timeout: 5_000 }).toBeGreaterThan(0);
  }
  const partners = await page.evaluate(() => window.__GAME__.partners);
  // Battles: your partner's move beside your health, no knockouts yet; J uses the move, and so does a held
  // click on the game (the HUD over it must let the click through).
  expect(game.battle).toMatchObject({ kos: 0, cooldown: 0 });
  await expect(page.getByTestId('kos')).toHaveText('0 KO');
  await expect(page.getByTestId('move')).toBeVisible();
  const cooldown = () => page.evaluate(() => window.__GAME__.battle.cooldown);
  await page.keyboard.press('KeyJ');
  await expect.poll(cooldown, { timeout: 5_000 }).toBeGreaterThan(0);
  await expect.poll(cooldown, { timeout: 20_000 }).toBe(0); // the sim runs slow on software rendering
  const view = page.viewportSize();
  await page.mouse.move(view.width * 0.3, view.height * 0.5);
  await page.mouse.down();
  await expect.poll(cooldown, { timeout: 5_000 }).toBeGreaterThan(0);
  await page.mouse.up();
  // A dodge roll kicks up dust.
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.__GAME__.vfx.pixelfx.active), { timeout: 5_000 }).toBeGreaterThan(0);

  testInfo.annotations.push({ type: 'vfx', description: JSON.stringify(await page.evaluate(() => window.__GAME__.vfx)) });
  testInfo.annotations.push({ type: 'partners', description: JSON.stringify(partners) });
  const png = await page.screenshot({ path: `test-results/phase1${fixture ? '-fixture' : ''}.png` });
  expect(await centreColours(page, png)).toBeGreaterThan(8);
  expect(errors).toEqual([]);
});

// The game-style look, chosen on the select screen: the Pokémon 3D API's models on the smooth island, with
// the smooth trainers. The choice is remembered.
test('the game-style look can be chosen instead', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'fixture', 'the default build covers it');
  const errors = collectErrors(page);
  await page.goto('./?seed=1234');
  await page.click('#btn-quick-match');
  await page.click('[data-models="pokemon3d"]');
  await expect(page.locator('.trainer-grid .card').first()).toHaveAttribute('data-trainer-id', 'game-kai');
  await page.locator('.trainer-grid .card').first().click();
  await page.click('#btn-start');
  await expect.poll(() => page.evaluate(() => window.__GAME__.state), { timeout: 20_000 }).toBe('match');
  expect(await page.evaluate(() => [window.__GAME__.pokemonModels, window.__GAME__.look, localStorage.getItem('royale-saph.look.v2')])).toEqual([
    'pokemon3d',
    'game',
    'pokemon3d',
  ]);
  // The Pokémon 3D API's models are large: as long as the default look used to get.
  await expect.poll(() => page.evaluate(() => window.__GAME__.partners.status), { timeout: 60_000 }).not.toBe('loading');
  testInfo.annotations.push({ type: 'partners', description: JSON.stringify(await page.evaluate(() => window.__GAME__.partners)) });
  expect(errors).toEqual([]);
});

// The Cobblemon look, kept for comparison behind ?pokemon=cobblemon: Cobblemon's models on the HD-2D island, with
// Cobblemon's trainers. From the bundle, every model must load.
test('the Cobblemon look is still there with ?pokemon=cobblemon', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'fixture', 'the default build covers it');
  const errors = collectErrors(page);
  await page.goto('./?seed=1234&pokemon=cobblemon');
  await page.click('#btn-quick-match');
  await expect(page.locator('[data-models="cobblemon"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('.trainer-grid .card').first().click();
  await page.click('#btn-start');
  await expect.poll(() => page.evaluate(() => window.__GAME__.state), { timeout: 20_000 }).toBe('match');
  expect(await page.evaluate(() => [window.__GAME__.pokemonModels, window.__GAME__.look])).toEqual(['cobblemon', 'hd2d']);
  const game = await page.evaluate(() => JSON.parse(JSON.stringify(window.__GAME__)));
  expect(game.cobblemon.source).toBe(HAS_BUNDLE ? 'bundle' : 'gitlab');
  if (HAS_BUNDLE) {
    expect(game.trainers.cobblemon).toEqual(['trainer', 'trainertall', 'trainershort', 'trainertiny', 'red']);
  }

  await expect.poll(() => page.evaluate(() => window.__GAME__.partners.status), { timeout: 30_000 }).not.toBe('loading');
  const partners = await page.evaluate(() => window.__GAME__.partners);
  testInfo.annotations.push({ type: 'partners', description: JSON.stringify(partners) });
  if (partners.loaded > 0) {
    await expect.poll(() => page.evaluate(() => window.__GAME__.partners.active), { timeout: 5_000 }).toBeGreaterThan(0);
  }
  if (HAS_BUNDLE) {
    expect(partners.status).toBe('ok');
    await expect.poll(() => page.evaluate(() => window.__GAME__.partners.active), { timeout: 5_000 }).toBeGreaterThan(20);
    expect(await page.evaluate(() => window.__GAME__.partners.wild)).toBeGreaterThan(10);
  }
  expect(errors).toEqual([]);
});
