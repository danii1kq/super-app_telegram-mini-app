const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');
const root = resolve(__dirname, '../dist');
const me = { id: '42', public_name: 'Test', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: [], rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const server = createServer((req, res) => { let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; } if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(root, 'index.html'); res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file)); });
let browser;
const watchdog = setTimeout(() => { console.error('WATCHDOG: browser scenario exceeded 45 seconds'); process.exit(2); }, 45_000);
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const viewport = process.argv.includes('--wide') ? { width: 1280, height: 800 } : { width: 390, height: 844 };
  const page = await browser.newPage({ viewport, timezoneId: 'UTC' });
  await page.clock.setFixedTime(new Date('2026-12-04T12:00:00Z'));
  page.setDefaultTimeout(8000);
  const step = text => console.log('STEP', text);
  const errors = [], requests = [], confirmations = [];
  let dayChecks = 0;
  let pulsePost;
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, openTelegramLink(url) { window.__weekShare = url; }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} } } }; });
  await page.route('https://telegram.org/**', r => r.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', async r => {
    const path = new URL(r.request().url()).pathname; requests.push(path);
    if (path === '/api/v1/auth/telegram') return r.fulfill({ json: { token: 'test', me } });
    if (path === '/api/v1/apps/day/status') return r.fulfill({ json: { linked: true, configured: true, builtin: true, import_available: true } });
    if (path === '/api/v1/apps/day/events') {
      const { searchParams } = new URL(r.request().url());
      if (searchParams.get('from') === '2026-12-04T00:00:00.000Z' && searchParams.get('to') === '2026-12-05T00:00:00.000Z') {
        if (++dayChecks <= 2) return r.fulfill({ status: 503 });
        return r.fulfill({ json: {
          events: [{ id: 'series:4:2026-12-04', title: 'Перенесённое занятие', starts_at: '2026-12-04T15:00:00Z',
            ends_at: '2026-12-04T16:00:00Z', all_day: false, location: 'Private', source_ref: 'not-for-pulse' }],
          meetings: [{ id: '34', title: 'Private meeting', starts_at: '2026-12-04T18:00:00Z', ends_at: '2026-12-04T19:00:00Z' }],
        } });
      }
      if (searchParams.get('from') !== '2026-11-30T00:00:00.000Z' || searchParams.get('to') !== '2026-12-07T00:00:00.000Z') {
        return r.fulfill({ json: { events: [], meetings: [] } });
      }
      return r.fulfill({ json: { events: [
        { id: 'series:1:2026-11-30', series_id: '1', title: 'Алгебра', starts_at: '2026-11-30T09:00:00Z',
          ends_at: '2026-11-30T10:00:00Z', all_day: false, location: 'A1', source_ref: 'not-for-share' },
        { id: '40', title: 'Личное событие', starts_at: '2026-12-01T08:00:00Z',
          ends_at: '2026-12-01T09:00:00Z', all_day: false, location: 'Private room' },
      ], meetings: [] } });
    }
    if (path === '/api/v1/me/today') return r.fulfill({ json: { date: '2026-11-29', events: [], meetings: [], deadlines: [], unread: 0, builtin_calendar: true, reminders: [] } });
    if (path === '/api/v1/day/import/preview') return r.fulfill({ json: { items: [
      { title: 'Алгебра', starts_at: '2026-11-30T04:00:00Z', ends_at: '2026-11-30T05:30:00Z', location: 'A1', uncertain: false },
      { title: 'Физика', starts_at: '2026-12-01T06:00:00Z', ends_at: '2026-12-01T07:30:00Z', location: 'B2', uncertain: false },
    ] } });
    if (path === '/api/v1/day/import/confirm') { confirmations.push(JSON.parse(r.request().postData())); return r.fulfill({ json: { series: [{ id: '1', title: 'Алгебра', first_date: '2026-11-30', last_date: '2026-12-14', timezone: 'Asia/Almaty', occurrences: 3 }] } }); }
    if (path === '/api/v1/split/groups') return r.fulfill({ json: { groups: [] } });
    if (path === '/api/v1/friends') return r.fulfill({ json: { friends: [], next_before: null } });
    if (path === '/api/v1/people') return r.fulfill({ json: { people: [{ id: '43', public_name: 'Мария' }] } });
    if (path === '/api/v1/pulse') {
      if (r.request().method() === 'POST') {
        assert.equal(pulsePost, undefined, 'ambiguous response must not trigger another publish');
        pulsePost = r.request().postDataJSON();
        return r.fulfill({ status: 503 });
      }
      return r.fulfill({ json: { statuses: pulsePost ? [{
        id: '23', author_id: '42', author_name: 'Test', text: pulsePost.text, mine: true, responded: false,
        created_at: '2026-12-04T12:00:00Z', expires_at: pulsePost.expires_at, responses: 0,
        time_slots: pulsePost.time_slots.map((slot, i) => ({ ...slot, id: String(i + 1), votes: 0, voted: false })),
      }] : [] } });
    }
    if (path.includes('/avatar')) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ json: {} });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  step('open calendar');
  await page.goto(base + '/calendar');
  await page.getByRole('button', { name: 'Поделиться неделей' }).click();
  const week = page.getByRole('dialog', { name: 'Поделиться неделей' });
  const preview = week.getByRole('textbox', { name: 'Предпросмотр' });
  assert.match(await preview.inputValue(), /Алгебра/);
  assert.doesNotMatch(await preview.inputValue(), /Личное событие|A1|Private room|not-for-share|series:/);
  await week.getByRole('checkbox', { name: /Личное событие/ }).check();
  await week.getByRole('checkbox', { name: 'Добавить места проведения' }).check();
  const confirmedText = await preview.inputValue();
  assert.match(confirmedText, /Private room/);
  await week.getByRole('button', { name: 'Поделиться в Telegram' }).click();
  const shared = new URL(await page.evaluate(() => window.__weekShare));
  assert.equal(shared.origin, 'https://t.me');
  assert.equal(shared.searchParams.get('text'), confirmedText);
  assert.equal(shared.searchParams.get('url'), base + '/');
  await week.getByRole('button', { name: 'Закрыть' }).click();
  await page.getByRole('button', { name: 'Импорт расписания', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: 'week.png', mimeType: 'image/png', buffer: Buffer.from('fixture') });
  await page.locator('input[type="checkbox"]').check();
  await page.getByRole('button', { name: 'Распознать расписание', exact: true }).click();
  await page.locator('input[value="Алгебра"]').waitFor();
  await page.getByRole('button', { name: 'Повторять еженедельно' }).click();
  await page.locator('input[type="date"]').last().fill('2026-12-14');
  assert.equal(await page.getByText('Занятий: 5', { exact: true }).count(), 1);
  await page.getByRole('button', { name: 'Сохранить расписание' }).click();
  await page.getByText('Расписание сохранено', { exact: true }).waitFor();
  assert.equal(confirmations.length, 1); assert.equal(confirmations[0].items.length, 2); assert.equal(confirmations[0].last_date, '2026-12-14'); assert.equal(confirmations[0].repeat, true);

  await page.getByRole('button', { name: 'К календарю' }).click();
  await page.getByRole('button', { name: 'Когда встретимся?' }).click();
  const finder = page.getByRole('dialog', { name: 'Когда встретимся?' });
  await finder.getByRole('button', { name: 'Повторить' }).click();
  await finder.getByRole('button', { name: '14:00–15:00' }).click();
  assert.equal(await finder.getByRole('button', { name: '15:00–16:00' }).count(), 0);
  assert.equal(await finder.getByRole('button', { name: '18:00–19:00' }).count(), 0);
  await finder.getByRole('button', { name: '16:00–17:00' }).click();
  await finder.getByRole('button', { name: 'Продолжить в SruPulse' }).click();
  await page.waitForURL('**/apps/pulse');
  await page.getByRole('textbox', { name: 'Название встречи' }).fill('Кофе');
  await page.getByRole('checkbox', { name: /Мария/ }).click();
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await page.getByRole('textbox', { name: 'Название встречи' }).waitFor({ state: 'detached' });
  assert.deepEqual(pulsePost, { text: 'Кофе', expires_at: '2026-12-04T13:00:00.000Z', audience: ['43'], time_slots: [
    { starts_at: '2026-12-04T14:00:00.000Z', ends_at: '2026-12-04T15:00:00.000Z' },
    { starts_at: '2026-12-04T16:00:00.000Z', ends_at: '2026-12-04T17:00:00.000Z' },
  ] });

  step('timetable saved; open today');
  await page.goto(base + '/today');
  await page.getByRole('button', { name: 'Быстрые действия' }).waitFor();
  const before = requests.filter(path => path === '/api/v1/split/groups').length;
  await page.getByRole('button', { name: 'Быстрые действия' }).click();
  assert.equal(requests.filter(path => path === '/api/v1/split/groups').length, before);
  await page.getByRole('button', { name: 'Загрузить чек' }).click();
  await page.getByRole('button', { name: 'Создать группу' }).waitFor();
  assert.equal(requests.filter(path => path === '/api/v1/split/groups').length, before + 1);
  await page.getByRole('button', { name: 'Создать группу' }).click();
  await page.waitForURL('**/apps/split');
  await page.getByPlaceholder('Название группы, например «Кафе»').waitFor();
  await page.goBack();
  await page.getByRole('button', { name: 'Быстрые действия' }).waitFor();
  await page.getByRole('button', { name: 'Быстрые действия' }).click();
  await page.getByRole('button', { name: 'Создать заявку' }).click();
  await page.getByRole('button', { name: 'Могу сделать' }).click();
  await page.waitForURL('**/apps/work/new');
  await page.getByRole('button', { name: 'Могу сделать', exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/apps/work/new');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ timetable: '2 rows, 5 occurrences, inclusive end, one confirmation', weekShare: 'matched preview, private fields excluded by default', quickActions: 'lazy groups, group creation, offer form', pageErrors: errors }));
  await browser.close();
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { clearTimeout(watchdog); if (browser) await browser.close(); server.close(); });
