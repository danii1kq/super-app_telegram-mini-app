// Requires a local API, isolated PostgreSQL and SRUNAL_BOT_TOKEN=123456:integration-test-only.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const base = process.env.SRUNAL_TEST_URL || 'http://127.0.0.1:18085';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Games integration must use a local test database');
const user = { id: 4500000000000 + crypto.randomInt(1_000_000_000), first_name: 'Game integration', language_code: 'ru' };
const fields = { auth_date: String(Math.floor(Date.now() / 1000)), signature: 'test-field', user: JSON.stringify(user) };
const secret = crypto.createHmac('sha256', 'WebAppData').update('123456:integration-test-only').digest();
fields.hash = crypto.createHmac('sha256', secret).update(Object.keys(fields).sort().map(key => key + '=' + fields[key]).join('\n')).digest('hex');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await context.addInitScript(({ raw, user }) => {
      localStorage.setItem('srufarm-tutorial', '1');
      const listeners = new Set();
      const events = new Map();
      window.__nativeBack = () => [...listeners].forEach(callback => callback());
      window.__setActive = active => {
        window.Telegram.WebApp.isActive = active;
        events.get(active ? 'activated' : 'deactivated')?.forEach(callback => callback());
      };
      window.Telegram = { WebApp: {
        initData: raw, initDataUnsafe: { user }, platform: 'android', version: '9.1', colorScheme: 'light', themeParams: {},
        isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {},
        onEvent(name, callback) { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(callback); },
        offEvent(name, callback) { events.get(name)?.delete(callback); },
        setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {},
        enableClosingConfirmation() {}, disableClosingConfirmation() {},
        HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} },
        BackButton: { show() {}, hide() {}, onClick: fn => listeners.add(fn), offClick: fn => listeners.delete(fn) },
        MainButton: { setText() {}, show() {}, hide() {}, enable() {}, disable() {}, showProgress() {}, hideProgress() {}, onClick() {}, offClick() {} },
      } };
    }, { raw: new URLSearchParams(fields).toString(), user });
    const page = await context.newPage();
    const errors = [];
    let reads = 0, leaderboardReads = 0;
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/v1/farm') reads++;
      if (path === '/api/v1/farm/leaderboard') leaderboardReads++;
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    await page.goto(base + '/apps/game');
    await page.getByRole('button', { name: /SruFarm/ }).click();
    await page.getByRole('button', { name: 'Моя ферма', exact: true }).waitFor();
    assert.equal(leaderboardReads, 0);
    await page.clock.install();
    await page.getByRole('button', { name: 'Игры', exact: true }).click();
    const idleReads = reads;
    await page.clock.runFor(6500);
    assert.equal(reads, idleReads, 'idle games must not poll every two seconds');
    await page.evaluate(() => window.__setActive(false));
    const hiddenReads = reads;
    await page.clock.runFor(20_000);
    assert.equal(reads, hiddenReads, 'minimized Mini App must stop polling');
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/farm'),
      page.evaluate(() => window.__setActive(true)),
    ]);
    await page.getByRole('button', { name: 'Моя ферма', exact: true }).click();
    const [harvest] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/v1/farm/actions') && response.request().method() === 'POST'),
      page.getByRole('button', { name: /собрать урожай/ }).first().click(),
    ]);
    assert.equal(harvest.status(), 200);
    assert.ok((await harvest.json()).state.barn.length > 0);
    await page.evaluate(() => window.__nativeBack());
    await page.getByRole('heading', { name: 'SruGame', exact: true }).waitFor();
    await page.getByRole('button', { name: /SruAura/ }).click();
    await page.getByRole('dialog').waitFor();
    await page.evaluate(() => window.__nativeBack());
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const [claim] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/v1/aura/farm') && response.request().method() === 'POST'),
      page.getByRole('button', { name: /Забрать ауру/ }).click(),
    ]);
    assert.equal(claim.status(), 200);
    assert.ok((await claim.json()).aura_gain > 0);
    assert.deepEqual(errors, []);
    console.log('PASS: real PostgreSQL login, idle/background polling, SruGame links, Farm harvest, Aura reward and native Back');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
