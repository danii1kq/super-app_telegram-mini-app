const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');
const root = resolve(__dirname, '../dist');
const me = { id: '42', public_name: 'Test', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: [], rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const receipt = { id: '9', group_id: '7', author_id: '42', status: 'collecting', version: 1, total_minor: '10000', discount_minor: '0', service_minor: '0', items: [{ id: '1', position: 0, name: 'Coffee', quantity: 1, amount_minor: '10000', unclear: false, units: { '42': 1 }, allocation_mode: 'units', parent_position: null }], created_at: '2026-11-29T08:00:00Z', approvals: [], payer_id: '42', description: 'Cafe', category: 'cafe' };
const server = createServer((req, res) => { let file = resolve(__dirname, '../dist', '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(__dirname, '../dist/index.html'); res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file)); });
let browser;
const watchdog = setTimeout(() => { console.error('WATCHDOG: split regression'); process.exit(2); }, 45_000);
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(8000);
  const errors = [], requests = [], submits = [];
  let receiptAttempts = 0, failReceipts = true;
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} } } }; });
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'test', me } });
    if (path === '/api/v1/split/groups/7/members') return route.fulfill({ json: { members: ['42', '43'], people: [{ id: '42', public_name: 'Test' }, { id: '43', public_name: 'Friend' }] } });
    if (path === '/api/v1/split/groups/7/receipts') {
      receiptAttempts++;
      if (failReceipts) return route.fulfill({ status: 503, json: { error: { code: 'temporary', message: 'temporary' } } });
      return route.fulfill({ json: { receipts: [] } });
    }
    if (path === '/api/v1/split/groups/7/balances') return route.fulfill({ json: { balances: [{ user_id: '43', paid_minor: '10000', share_minor: '10000', balance_minor: '0', settled_minor: '0' }] } });
    if (path === '/api/v1/split/groups/7/expenses') return route.fulfill({ json: { expenses: [] } });
    if (path === '/api/v1/split/receipts/9' && route.request().method() === 'GET') return route.fulfill({ json: receipt });
    if (path === '/api/v1/split/receipts/9/submit') {
      const body = JSON.parse(route.request().postData()); submits.push(body);
      if (submits.length === 1) return route.abort('failed');
      return route.fulfill({ json: { ...receipt, status: 'review', version: 2 } });
    }
    if (path === '/api/v1/split/groups/7/debts') return route.fulfill({ json: { debts: [] } });
    if (path.includes('/avatar')) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ json: {} });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  await page.goto(base + '/apps/split/7');
  await page.getByText('Friend', { exact: true }).first().waitFor();
  await page.getByText('Проверьте соединение и повторите.', { exact: true }).waitFor();
  assert.equal(requests.filter(path => path === '/api/v1/people').length, 0);
  failReceipts = false;
  await page.getByRole('button', { name: 'Обновить', exact: true }).click();
  await page.getByText('Чеков пока нет', { exact: true }).waitFor();
  assert.ok(receiptAttempts >= 2);

  await page.goto(base + '/apps/split/7/receipts/9');
  await page.getByRole('button', { name: 'Проверил, отправить всем на подтверждение', exact: true }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Проверил, отправить всем на подтверждение', exact: true }).click();
  await page.getByText('На подтверждении', { exact: true }).first().waitFor();
  assert.equal(submits.length, 2);
  assert.equal(submits[0].client_request_id, submits[1].client_request_id);

  await page.goto(base + '/apps/split/7/debts');
  await page.getByRole('button', { name: 'Записать долг', exact: true }).click();
  const friend = page.getByRole('button', { name: 'Friend', exact: true }).first();
  await friend.click();
  assert.equal(await friend.getAttribute('aria-pressed'), 'true');
  assert.ok((await friend.boundingBox()).height >= 44);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ group: 'group-scoped people, receipt error and retry', submit: 'same request id after lost response', accessibility: 'pressed state and 44px target', pageErrors: errors }));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { clearTimeout(watchdog); if (browser) await browser.close(); server.close(); });
