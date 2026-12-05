const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');
const root = resolve(__dirname, '../dist');
const server = createServer((req, res) => { let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; } if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(root, 'index.html'); res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file)); });
const me = { id: '42', public_name: 'Test', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: [], rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const post = { id: '1', author: { id: '42', name: 'Artist', avatar: '', following: false }, title: 'Artwork', caption: '', tags: [], section: '', created_at: '2026-11-29T08:00:00Z', feedback_question: '', nsfw: false, pictures: [{ id: '101', width: 800, height: 600, position: 0 }, { id: '102', width: 800, height: 600, position: 1 }, { id: '103', width: 800, height: 600, position: 2 }], likes: 0, comments: 0, shares: 0, liked: false, saved: false, votes: 0, voted: false };
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
let browser;
const watchdog = setTimeout(() => { console.error('WATCHDOG'); process.exit(2); }, 45_000);
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const viewport = process.argv.includes('--wide') ? { width: 1280, height: 800 } : { width: 390, height: 844 };
  const page = await browser.newPage({ viewport, hasTouch: true }); page.setDefaultTimeout(8000);
  const errors = [], expenses = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, showConfirm(_text, callback) { callback(true); }, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} } } }; });
  await page.route('https://telegram.org/**', r => r.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', r => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/v1/auth/telegram') return r.fulfill({ json: { token: 'test', me } });
    if (path === '/api/v1/art/posts/1') return r.fulfill({ json: post });
    if (path === '/api/v1/art/profiles/42') return r.fulfill({ json: { id: '42', followers: 0, following: 0, posts: 0,
      settings: { name: 'Artist', blocks: ['gallery'], sections: [], tags: [] } } });
    if (path === '/api/v1/art/feed') {
      const { searchParams } = new URL(r.request().url());
      const items = searchParams.has('author') ? [] : Array.from({ length: 24 }, (_, i) => ({ ...post, id: String(i + 1), title: 'Work ' + (i + 1) }));
      return r.fulfill({ json: { items, next: '' } });
    }
    if (path.startsWith('/api/v1/art/media/')) return r.fulfill({ body: pixel, contentType: 'image/png' });
    if (path === '/api/v1/art/posts/1/comments') return r.fulfill({ json: { items: [], next: '' } });
    if (path === '/api/v1/split/groups/7/members') return r.fulfill({ json: { members: ['42', '43'], people: [{ id: '42', public_name: 'Test' }, { id: '43', public_name: 'Friend' }] } });
    if (path === '/api/v1/split/groups/7/expenses' && r.request().method() === 'POST') { expenses.push(JSON.parse(r.request().postData())); return r.fulfill({ json: { id: '1', group_id: '7', author_id: '42', payer_id: '42', description: 'Такси домой', amount_minor: '120000', spent_at: '2026-11-29T08:00:00Z', version: 1, shares: {} } }); }
    if (path.includes('/expenses') || path.includes('/balances') || path.includes('/receipts')) return r.fulfill({ json: path.includes('/balances') ? { balances: [] } : path.includes('/receipts') ? { receipts: [] } : { expenses: [] } });
    if (path === '/api/v1/people') return r.fulfill({ json: { people: [] } });
    if (path.includes('/avatar')) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ json: {} });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  await page.goto(base + '/apps/art/post/1');
  await page.getByRole('button', { name: 'Сравнить с эскизом' }).click();
  const range = page.locator('#art-comparison-position');
  await range.waitFor(); await range.focus(); await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight');
  assert.equal(await range.inputValue(), '1');
  await page.locator('select').selectOption('103');
  assert.equal(await page.locator('select').inputValue(), '103');
  const touch = page.locator('.art-comparison-touch-range');
  const box = await touch.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width * .73, y = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(Number(await range.inputValue()) >= 65 && Number(await range.inputValue()) <= 85);
  await page.getByRole('button', { name: 'Закрыть' }).click();

  await page.goto(base + '/apps/art?mode=saved&tag=design');
  const card = page.locator('[data-art-feed-card="9"]');
  const scroller = page.locator('.art-feed-scroll');
  const artTabs = page.getByRole('navigation', { name: 'SruArt' });
  await card.waitFor();
  const offset = await card.evaluate(node => {
    const parent = node.closest('.art-feed-scroll');
    parent.scrollTop += node.getBoundingClientRect().top - parent.getBoundingClientRect().top - 12;
    return parent.scrollTop;
  });
  assert.ok(offset > 300);
  await artTabs.getByRole('link', { name: 'Моя галерея' }).click();
  await page.waitForURL('**/apps/art/gallery/42');
  await artTabs.getByRole('link', { name: 'Лента' }).click();
  await page.waitForURL('**/apps/art?mode=saved&tag=design');
  await page.waitForFunction(offset => Math.abs(document.querySelector('.art-feed-scroll')?.scrollTop - offset) < 3, offset);
  await page.waitForFunction(() => document.querySelector('#art-search')?.value === '#design');
  await page.goBack();
  await page.waitForURL('**/apps/art/gallery/42');
  await page.goBack();
  await page.waitForURL('**/apps/art?mode=saved&tag=design');
  await scroller.waitFor();
  await page.waitForFunction(offset => Math.abs(document.querySelector('.art-feed-scroll')?.scrollTop - offset) < 3, offset);

  await page.goto(base + '/apps/split/7');
  await page.getByRole('button', { name: 'Добавить расход' }).click();
  await page.locator('input').nth(0).fill('Такси домой');
  await page.locator('select').selectOption('transport');
  await page.getByRole('button', { name: 'Friend', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить как шаблон' }).click();
  await page.getByRole('button', { name: 'Применить шаблон' }).click();
  await page.locator('input').nth(1).fill('1200');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.waitForTimeout(300);
  assert.equal(expenses.length, 1); assert.equal(expenses[0].category, 'transport'); assert.equal(expenses[0].amount_minor, '120000'); assert.deepEqual(expenses[0].participants.sort(), ['42', '43']);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ art: 'keyboard range, stage selection, touch range', split: 'template applied, category and participants preserved', pageErrors: errors }));
  await browser.close(); browser = null;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { clearTimeout(watchdog); if (browser) await browser.close(); server.close(); });
