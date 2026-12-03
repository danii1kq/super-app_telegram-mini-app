const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');
const root = resolve(process.env.SRUNAL_TEST_DIST || resolve(__dirname, '../dist'));
const me = { id: '42', public_name: 'Test', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: [], rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const receipt = { id: '9', group_id: '7', author_id: '42', status: 'collecting', version: 1, total_minor: '10000', discount_minor: '0', service_minor: '0', items: [{ id: '1', position: 0, name: 'Coffee', quantity: 1, amount_minor: '10000', unclear: false, units: { '42': 1 }, allocation_mode: 'units', parent_position: null }], created_at: '2026-11-29T08:00:00Z', approvals: [], payer_id: '42', description: 'Cafe', category: 'cafe' };
const server = createServer((req, res) => {
  let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (file !== root && !file.startsWith(root + sep)) return res.writeHead(404).end();
  if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(root, 'index.html');
  res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream');
  res.end(readFileSync(file));
});
let browser, page;
const watchdog = setTimeout(() => { console.error('WATCHDOG: split regression'); process.exit(2); }, 45_000);
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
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
  let receiptStatus = 503;
  let throttledRequests = 0;
  let releaseReceipt;
  const firstReceipt = new Promise(resolve => { releaseReceipt = resolve; });
  await page.route('**/api/v1/split/receipts/19', async route => {
    await firstReceipt;
    if (receiptStatus === 429) {
      throttledRequests++;
      return route.fulfill({ status: 429, headers: { 'Retry-After': '60' }, body: '' });
    }
    return receiptStatus === 200 ? route.fulfill({ json: { ...receipt, id: '19' } }) :
      route.fulfill({ status: receiptStatus, body: receiptStatus === 503 ? '<html>Service unavailable</html>' : '' });
  });
  await page.goto(base + '/?tgWebAppStartParam=split_receipt_19');
  await page.getByRole('status', { name: 'Загрузка', exact: true }).waitFor();
  releaseReceipt();
  await page.getByText('Проверьте соединение и повторите.', { exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/apps/split/open/19');
  receiptStatus = 200;
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await page.waitForURL('**/apps/split/7/receipts/19');
  assert.equal(requests.filter(path => path === '/api/v1/feed').length, 0);
  for (receiptStatus of [403, 404]) {
    await page.goto(base + '/apps/split/open/19');
    await page.getByText('Чек недоступен', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Повторить', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'К списку групп', exact: true }).click();
    await page.waitForURL('**/apps/split');
  }
  receiptStatus = 429;
  await page.goto(base + '/apps/split/open/19');
  await page.getByText(/^Повторите в /).waitFor();
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await page.getByText(/^Повторите в /).waitFor();
  assert.equal(throttledRequests, 1);

  const task = { id: '51', author_id: me.id, author_name: me.public_name, title: 'Проверка вложений', body: 'Материалы к учебному заданию.',
    category: 'drawing', kind: 'help', state: 'open', version: 1, created_at: receipt.created_at, files: 2, offers: 0, mine: true, assigned: false };
  const publishKeys = [], acceptedFiles = new Map(), uploads = [];
  await page.route('**/api/v1/work/tasks', route => {
    assert.equal(route.request().method(), 'POST');
    const key = route.request().headers()['idempotency-key'];
    assert.ok(key);
    publishKeys.push(key);
    // Both responses address the same committed task, but the first never reached the client.
    return publishKeys.length === 1 ? route.abort('failed') : route.fulfill({ status: 201, json: task });
  });
  await page.route('**/api/v1/work/tasks/51/files*', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { files: [...acceptedFiles.values()] } });
    const key = route.request().headers()['idempotency-key'];
    assert.ok(key);
    const name = new URL(route.request().url()).searchParams.get('name');
    uploads.push({ key, name });
    const first = !acceptedFiles.has(key);
    if (first) acceptedFiles.set(key, { id: String(acceptedFiles.size + 1), name, mime: 'application/pdf', size: 9, kind: 'brief', created_at: receipt.created_at });
    return name === 'second.pdf' && first ? route.abort('failed') : route.fulfill({ status: 201, json: acceptedFiles.get(key) });
  });
  await page.route('**/api/v1/work/tasks/51', route => route.fulfill({ json: task }));
  await page.route('**/api/v1/work/tasks/51/offers', route => route.fulfill({ json: { offers: [] } }));
  await page.goto(base + '/apps/work/new');
  await page.locator('#work-title').fill(task.title);
  await page.locator('#work-body').fill(task.body);
  await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
  await page.getByText('Failed to fetch', { exact: true }).waitFor();
  await page.reload();
  await page.locator('#work-title').waitFor();
  assert.equal(await page.locator('#work-title').inputValue(), task.title);
  await page.locator('#work-files').setInputFiles(['first.pdf', 'second.pdf'].map(name =>
    ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n') })));
  await page.getByRole('button', { name: 'Опубликовать', exact: true }).click();
  await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).waitFor();
  const submitted = page.getByRole('listitem').filter({ hasText: 'first.pdf' });
  assert.match(await submitted.innerText(), /Прикреплён/);
  const pending = page.getByRole('listitem').filter({ hasText: 'second.pdf' });
  assert.match(await pending.innerText(), /Ожидает загрузки/);
  await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
  await page.waitForURL('**/apps/work/task/51');
  assert.equal(publishKeys.length, 2);
  assert.equal(publishKeys[0], publishKeys[1]);
  assert.deepEqual(uploads.map(item => item.name), ['first.pdf', 'second.pdf', 'second.pdf']);
  assert.equal(uploads[1].key, uploads[2].key);
  assert.equal(acceptedFiles.size, 2);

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
  console.log(JSON.stringify({ work: 'lost task and file responses retried with the same keys; two files accepted once',
    link: 'loading, 503 and retry, 403/404, zero feed requests', group: 'group-scoped people, receipt error and retry',
    submit: 'same request id after lost response', accessibility: 'pressed state and 44px target', pageErrors: errors }));
})().catch(async error => {
  console.error(error);
  if (page) console.error(page.url(), (await page.locator('body').innerText()).slice(0, 1200));
  process.exitCode = 1;
}).finally(async () => { clearTimeout(watchdog); if (browser) await browser.close(); server.close(); });
