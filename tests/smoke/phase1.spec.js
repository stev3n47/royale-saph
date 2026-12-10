import { expect, test } from '@playwright/test';

// 404s for assets that are missing on purpose are expected: the whole pack in the
// default run, one fixture file in the fixture run. Every other console error fails.
const EXPECTED_MISSING = /\/royale-saph\/(assets|__fixtures__)\//;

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

test('Quick Match starts a 24-trainer match', async ({ page }, testInfo) => {
  const fixture = testInfo.project.name === 'fixture';
  const errors = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location()?.url ?? '';
    if (message.text().startsWith('Failed to load resource') && EXPECTED_MISSING.test(url)) return;
    errors.push(`${message.text()} (${url})`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));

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
  if (fixture) {
    expect(game.assetReport.manifest).toBe('ok');
    expect(game.assetReport.loaded).toBeGreaterThanOrEqual(1);
    expect(game.assetReport.fallbacks.length).toBeGreaterThanOrEqual(1);
  } else {
    expect(game.assetReport.manifest).toBe('missing');
  }

  const png = await page.screenshot({ path: `test-results/phase1${fixture ? '-fixture' : ''}.png` });
  expect(await centreColours(page, png)).toBeGreaterThan(8);
  expect(errors).toEqual([]);
});
