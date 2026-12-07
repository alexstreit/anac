/**
 * Helpers for checking the game in a headless browser (Playwright is preinstalled).
 *
 *   const { open } = require('/home/user/anac/scripts/browser.cjs');
 *   const { page, errors, close } = await open({ port: 4201, phone: true });
 *   // ... a new INTRO game is running, the capital is selected ...
 *
 * Serve a build first:  npx vite build --outDir <dir> && npx vite preview --outDir <dir> --port <port> --strictPort
 */
const { chromium, devices } = require('playwright');

async function open({ port = 4173, phone = true, scenario = 'Reconstruction: 4021', name = 'Trantor' } = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(phone ? { ...devices['iPhone 13'] } : { viewport: { width: 1400, height: 850 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + ' ' + String(e.stack || '').split('\n').slice(1, 4).join(' | ')));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  await page.goto(`http://localhost:${port}/`);
  await page.click('text=New game');
  await page.waitForSelector('.card');
  await page.click(`.card >> text=${scenario}`);
  // intro pages
  for (let i = 0; i < 8; i++) {
    const c = await page.$('.dlg-window >> text=/^(Continue|Begin)$/');
    if (!c) break;
    await c.click();
    await page.waitForTimeout(100);
  }
  // number of players (if asked)
  if (await page.$('.dlg-window .nx-seg input[type=radio]') && !(await page.$('.dlg-window #empire-name'))) {
    await page.click('.dlg-window button.primary');
    await page.waitForTimeout(200);
  }
  await page.fill('.dlg-window #empire-name', name);
  await page.click('.dlg-window button.primary');
  await page.waitForTimeout(600);
  // yearly report
  const rep = await page.$('.dlg-window button.primary');
  if (rep) await rep.click();
  await page.waitForTimeout(600);
  await selectCapital(page);
  return { page, errors, browser, close: () => browser.close() };
}

/** Centre the map on the capital and tap it, so it is the current selection. */
async function selectCapital(page) {
  await page.click('.nx-nav button:has-text("Worlds")');
  await page.waitForTimeout(200);
  await page.click('.nx-row');
  await page.waitForTimeout(300);
}

/** End the turn and dismiss the yearly report. */
async function endTurn(page) {
  await page.click('.nx-end');
  await page.waitForTimeout(200);
  const ok = await page.$('.dlg-window button.primary');
  if (ok) await ok.click();
  await page.waitForTimeout(2500);
  const rep = await page.$('.dlg-window button.primary');
  if (rep) await rep.click();
  await page.waitForTimeout(400);
}

/** Text of the open dialog, or ''. */
async function dialogText(page) {
  return (await page.$('.dlg-window')) ? page.innerText('.dlg-window') : '';
}

module.exports = { open, selectCapital, endTurn, dialogText };
