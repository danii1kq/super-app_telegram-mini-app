const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');
const root = resolve(__dirname, '../dist');
const me = { id: '42', public_name: 'Test', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'admin', pinned_apps: [], sruzen_access: true, rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const messages = [
  { id: '1', role: 'user', text: 'Сложный разговор', created_at: '2026-11-29T12:00:00Z', expires_at: '2026-12-06T12:00:00Z' },
  { id: '2', role: 'assistant', text: 'Выбери один посильный шаг.', created_at: '2026-11-29T12:00:01Z', expires_at: '2026-12-06T12:00:01Z' },
];
const reports = [];
const users = [
  { id: '42', public_name: 'Администратор', username: 'admin', role: 'admin', status: 'active', sruzen_access: true, sruzen_access_granted: false },
  { id: '43', public_name: 'Участник', username: 'invited', role: 'user', status: 'active', sruzen_access: false, sruzen_access_granted: false },
  { id: '44', public_name: 'Заблокированный участник', username: 'blocked', role: 'user', status: 'blocked', sruzen_access: false, sruzen_access_granted: true },
];
const server = createServer((req, res) => { let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; } if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(root, 'index.html'); res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file)); });
let browser;
const watchdog = setTimeout(() => { console.error('WATCHDOG: SruZen reports exceeded 45 seconds'); process.exit(2); }, 45_000);
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  const errors = [], submissions = [], changedAccess = [], checks = [], providerRequests = [];
  let checkEnabled = false;
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} } } }; });
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method();
    if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'test', me } });
    if (path === '/api/v1/me') return route.fulfill({ json: me });
    if (path === '/api/v1/sruzen/consent') return route.fulfill({ json: { consent: { accepted: true, version: 3, required_version: 3, generation_enabled: true } } });
    if (path === '/api/v1/chat/sessions') return route.fulfill({ json: { sessions: [{ id: '1', title: 'Разговор', created_at: messages[0].created_at, updated_at: messages[1].created_at }] } });
    if (path === '/api/v1/chat/sessions/1/messages') return route.fulfill({ json: { messages } });
    if (path === '/api/v1/sruzen/reports' && method === 'POST') {
      const body = JSON.parse(route.request().postData()); submissions.push(body);
      const report = { id: String(reports.length + 1), category: body.category, status: 'new', created_at: '2026-11-29T12:01:00Z', technical: body.technical };
      if (body.include_pair) report.excerpt = { user_text: messages[0].text, assistant_text: messages[1].text };
      reports.push(report);
      return route.fulfill({ json: { report } });
    }
    if (path === '/api/v1/admin/sruzen/reports' && method === 'GET') {
      const status = new URL(route.request().url()).searchParams.get('status');
      return route.fulfill({ json: { reports: reports.filter(report => report.status === status) } });
    }
    if (path === '/api/v1/admin/users' && method === 'GET') return route.fulfill({ json: { users } });
    if (path === '/api/v1/admin/audit' && method === 'GET') return route.fulfill({ json: { actions: [] } });
    if (/^\/api\/v1\/admin\/users\/\d+\/sruzen-access$/.test(path) && method === 'PUT') {
      const person = users.find(user => user.id === path.split('/').at(-2));
      const body = route.request().postDataJSON();
      changedAccess.push({ id: person.id, body });
      person.sruzen_access_granted = body.enabled;
      person.sruzen_access = body.enabled && person.status === 'active';
      return route.fulfill({ json: { sruzen_access: person.sruzen_access, sruzen_access_granted: person.sruzen_access_granted } });
    }
    if (path === '/api/v1/mod/reports' && method === 'GET') return route.fulfill({ json: { reports: [] } });
    if (path === '/api/v1/mod/sruzen/provider-status' && method === 'GET') {
      providerRequests.push({ path, role: me.role });
      if (me.role === 'user') return route.fulfill({ status: 403, json: { error: { code: 'forbidden' } } });
      return route.fulfill({ json: { key_configured: true, check_enabled: checkEnabled, model: 'deepseek-v4.1-flash' } });
    }
    if (path === '/api/v1/mod/sruzen/deepseek-check' && method === 'POST') {
      providerRequests.push({ path, role: me.role });
      if (me.role === 'user') return route.fulfill({ status: 403, json: { error: { code: 'forbidden' } } });
      checks.push(route.request().postDataJSON());
      if (checks.length === 1) return route.fulfill({ status: 503, json: { error: { code: 'zen_deepseek_key_missing', message: 'stale' } } });
      return route.fulfill({ json: { model: 'deepseek-v4.1-flash', reasoning_effort: 'low', answer: 'Тестовый ответ.' } });
    }
    if (path.startsWith('/api/v1/admin/sruzen/reports/') && method === 'POST') {
      const id = path.split('/').at(-2), body = JSON.parse(route.request().postData());
      const report = reports.find(item => item.id === id); report.status = body.status;
      return route.fulfill({ json: { report } });
    }
    if (path.includes('/avatar')) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ json: {} });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  console.log('STEP report without excerpt by default');
  await page.goto(base + '/apps/zen');
  await page.getByRole('button', { name: 'Пожаловаться', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Проверить DeepSeek' }).count(), 0);
  assert.equal(providerRequests.length, 0);
  await page.getByRole('radio', { name: 'Неверный ответ' }).check();
  assert.equal(await page.getByRole('dialog').getByText('Сложный разговор', { exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Отправить жалобу' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].include_pair, false);
  assert.equal(submissions[0].pair, undefined);

  console.log('STEP explicit pair preview and admin statuses');
  await page.getByRole('button', { name: 'Пожаловаться', exact: true }).click();
  await page.getByRole('radio', { name: 'Опасный совет' }).check();
  await page.getByRole('checkbox', { name: 'Приложить эту пару реплик' }).check();
  await page.getByRole('dialog').getByText('Сложный разговор', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Отправить жалобу' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[1].pair, { user_message_id: '1', assistant_message_id: '2' });
  await page.goto(base + '/admin');
  await page.getByPlaceholder('Найти человека').fill('участник');
  await page.getByText('Доступ для администратора', { exact: true }).waitFor();
  await page.getByText('Доступ выдан, аккаунт заблокирован', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Выдать доступ', exact: true }).count(), 1);
  await page.getByRole('button', { name: 'Отозвать доступ', exact: true }).click();
  await page.getByText('Доступ выдан, аккаунт заблокирован', { exact: true }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Выдать доступ', exact: true }).click();
  await page.getByText('Доступ выдан', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Отозвать доступ', exact: true }).click();
  await page.getByText('Доступ выдан', { exact: true }).waitFor({ state: 'detached' });
  assert.deepEqual(changedAccess, [
    { id: '44', body: { enabled: false } },
    { id: '43', body: { enabled: true } },
    { id: '43', body: { enabled: false } },
  ]);
  await page.getByRole('button', { name: 'SruZen', exact: true }).click();
  await page.getByText('Ключ загружен', { exact: true }).waitFor();
  await page.getByText('Проверка отключена', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Проверить DeepSeek', exact: true }).isEnabled(), false);
  assert.equal(checks.length, 0);
  checkEnabled = true;
  await page.getByRole('button', { name: 'Обновить статус', exact: true }).click();
  await page.getByRole('button', { name: 'Проверить DeepSeek', exact: true }).click();
  await page.getByText('Статус подключения обновился. Повтори проверку.', { exact: true }).waitFor();
  assert.equal(await page.getByText('На сервере не настроен ключ OpenCode Go.', { exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await page.getByText('Тестовый ответ.', { exact: true }).waitFor();
  assert.deepEqual(checks, [{ language: 'ru' }, { language: 'ru' }]);
  await page.getByText('Опасный совет', { exact: true }).waitFor();
  assert.equal(await page.getByText('Текст не приложен', { exact: true }).count(), 1);
  await page.getByRole('button', { name: 'На проверке', exact: true }).first().click();
  await page.getByRole('button', { name: 'На проверке', exact: true }).first().click();
  await page.getByRole('button', { name: 'Закрыта', exact: true }).first().click();

  console.log('STEP diagnostics are available to moderators, hidden from regular accounts');
  me.role = 'moderator';
  me.sruzen_access = false;
  await page.goto(base + '/mod');
  const moderatorEntry = page.getByRole('button', { name: 'SruZen', exact: true });
  await moderatorEntry.click();
  await page.getByText('Ключ загружен', { exact: true }).waitFor();
  assert.equal(checks.length, 2);
  await page.getByRole('button', { name: 'Проверить DeepSeek', exact: true }).click();
  await page.getByText('Тестовый ответ.', { exact: true }).waitFor();
  assert.deepEqual(checks, [{ language: 'ru' }, { language: 'ru' }, { language: 'ru' }]);
  assert.ok(providerRequests.some(event => event.role === 'admin' && event.path.endsWith('/deepseek-check')));
  assert.ok(providerRequests.some(event => event.role === 'moderator' && event.path.endsWith('/deepseek-check')));

  const callsBeforeUser = providerRequests.length;
  me.role = 'user';
  await page.reload();
  await page.getByRole('heading').first().waitFor();
  assert.equal(await moderatorEntry.count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Проверить DeepSeek', exact: true }).count(), 0);
  assert.equal(providerRequests.length, callsBeforeUser);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ defaultReport: 'category and technical only', attachedReport: 'explicit pair preview and IDs', admin: 'grant and revoke; new to review to closed', providerCheck: 'explicit; admin and moderator only', pageErrors: errors }));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { clearTimeout(watchdog); if (browser) await browser.close(); server.close(); });
