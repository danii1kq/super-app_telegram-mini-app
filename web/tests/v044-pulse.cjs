const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');
const root = resolve(__dirname, '../dist');
const server = createServer((req, res) => { let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; } if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(root, 'index.html'); res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file)); });
const me = id => ({ id, public_name: 'User ' + id, lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: [], rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } });
const slots = [{ id: '11', starts_at: '2026-11-30T10:00:00Z', ends_at: '2026-11-30T11:00:00Z' }, { id: '12', starts_at: '2026-11-30T12:00:00Z', ends_at: '2026-11-30T13:00:00Z' }];
const status = { id: '1', author_id: '1', author_name: 'Organizer', text: 'Встреча', expires_at: '2026-11-30T20:00:00Z', created_at: '2026-11-29T08:00:00Z', responses: 0, mine: false, responded: false, time_slots: slots.map(s => ({ ...s, votes: 0, voted: false })) };
let voteSets = { '2': [], '3': [] }, finalCalls = 0;
function feed(id) { return { statuses: [{ ...status, mine: id === '1', responded: voteSets[id]?.length > 0, time_slots: slots.map(s => ({ ...s, votes: Object.values(voteSets).filter(set => set.includes(s.id)).length, voted: voteSets[id]?.includes(s.id) || false })), meeting_scheduled: finalCalls > 0, final_slot_id: finalCalls ? '11' : undefined }], meetings: [] }; }
let browser;
const watchdog = setTimeout(() => { console.error('WATCHDOG'); process.exit(2); }, 45_000);
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function account(id) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage(); page.setDefaultTimeout(8000);
    await page.clock.setFixedTime(new Date('2026-11-30T09:00:00Z'));
    await page.addInitScript(userId => { window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: Number(userId) } }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, showConfirm(_text, callback) { callback(true); }, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} } } }; }, id);
    await page.route('https://telegram.org/**', r => r.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.route('**/api/v1/**', r => {
      const path = new URL(r.request().url()).pathname;
      if (path === '/api/v1/auth/telegram') return r.fulfill({ json: { token: id, me: me(id) } });
      if (path === '/api/v1/pulse' && r.request().method() === 'GET') return r.fulfill({ json: feed(id) });
      if (path === '/api/v1/pulse/1/time-votes') { voteSets[id] = JSON.parse(r.request().postData()).slot_ids; return r.fulfill({ json: { ok: true } }); }
      if (path === '/api/v1/pulse/1/final-slot') { finalCalls++; return r.fulfill({ json: { id: '1', title: 'Встреча', starts_at: slots[0].starts_at, ends_at: slots[0].ends_at, mine: true, attendance: 'going', in_calendar: false, going: 1 } }); }
      if (path === '/api/v1/pulse-meetings/1') return r.fulfill({ json: { id: '1', title: 'Встреча', starts_at: slots[0].starts_at, ends_at: slots[0].ends_at, mine: id === '1', attendance: id === '1' ? 'going' : 'invited', in_calendar: false, going: 1, members: [] } });
      if (path.includes('/avatar')) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ json: {} });
    });
    await page.goto(base + '/apps/pulse');
    await page.getByText('Встреча', { exact: true }).waitFor();
    return { context, page };
  }
  const first = await account('2');
  await first.page.getByRole('checkbox').nth(0).click();
  await first.page.getByRole('checkbox').nth(1).click();
  await first.page.getByRole('button', { name: 'Сохранить выбор' }).click();
  await first.page.getByText('Выбор сохранён', { exact: true }).waitFor();
  assert.deepEqual(voteSets['2'], ['11', '12']);
  await first.page.getByRole('checkbox').nth(1).click();
  await first.page.getByRole('button', { name: 'Сохранить выбор' }).click();
  await first.page.waitForTimeout(200);
  assert.deepEqual(voteSets['2'], ['11']);
  const second = await account('3');
  await second.page.getByRole('checkbox').nth(0).click();
  await second.page.getByRole('button', { name: 'Сохранить выбор' }).click();
  await second.page.waitForTimeout(200);
  assert.deepEqual(voteSets['3'], ['11']);
  await first.page.getByRole('button', { name: 'Обновить голоса' }).click();
  await first.page.waitForTimeout(200);
  assert.equal(await first.page.getByText('2 голосов', { exact: true }).count(), 1);
  const owner = await account('1');
  await owner.page.getByText('2 голосов', { exact: true }).waitFor();
  await owner.page.getByRole('radio').first().check();
  await owner.page.getByRole('button', { name: 'Выбрать итоговое время' }).click();
  await owner.page.waitForURL('**/apps/pulse/meetings/1');
  assert.equal(finalCalls, 1);
  console.log(JSON.stringify({ accounts: 2, changedVote: true, refreshedCounts: 2, finalCalls, meeting: 'opened' }));
  await Promise.all([first.context.close(), second.context.close(), owner.context.close()]);
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { clearTimeout(watchdog); if (browser) await browser.close(); server.close(); });
