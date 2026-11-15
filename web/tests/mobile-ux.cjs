// Build both frontends first. Run with Playwright available through NODE_PATH.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync, readdirSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require('playwright');

const root = resolve(__dirname, '../..');
const mainDist = resolve(root, 'web/dist');
const docDist = resolve(root, 'services/docgen/miniapp/dist');
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const docgen = path.startsWith('/docgen/');
  const dist = docgen ? docDist : mainDist;
  let file = resolve(dist, '.' + (docgen ? path.slice(7) : path));
  if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(dist, 'index.html');
  res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' })[extname(file)] || 'application/octet-stream');
  res.end(readFileSync(file));
});

const me = { id: '42', public_name: 'UX test', lang: 'ru', theme: 'light', timezone: 'Asia/Qyzylorda' };
const events = [
  ['1', 'Past lesson', '2026-11-10'], ['2', 'Today lesson', '2026-11-11'],
  ['3', 'Future lesson', '2026-11-13'], ['4', 'Archived lesson', '2026-11-04'],
].map(([id, title, day]) => ({ id, title, starts_at: day + 'T09:00:00+05:00', ends_at: day + 'T10:00:00+05:00', all_day: false, editable: true, version: 1 }));

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Qyzylorda' });
    await context.addInitScript(() => {
      const back = new Set(), main = new Set();
      window.__nativeBack = () => [...back].forEach(fn => fn());
      window.__nativeMain = () => [...main].forEach(fn => fn());
      window.__backListeners = () => back.size;
      window.Telegram = { WebApp: {
        initData: 'test-only', initDataUnsafe: { user: { id: 42, first_name: 'UX test', language_code: 'ru' } },
        platform: 'android', version: '9.1', colorScheme: 'light', themeParams: {},
        isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {},
        setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {},
        disableVerticalSwipes: () => { window.__swipesDisabled = true; }, enableVerticalSwipes() {},
        enableClosingConfirmation() {}, disableClosingConfirmation() {},
        showAlert() {}, showConfirm: (_text, callback) => callback(true), showPopup: (_options, callback) => callback('leave'),
        BackButton: { show: () => { window.__backVisible = true; }, hide: () => { window.__backVisible = false; }, onClick: fn => back.add(fn), offClick: fn => back.delete(fn) },
        MainButton: { setText() {}, show() {}, hide() {}, enable() {}, disable() {}, showProgress() {}, hideProgress() {}, onClick: fn => main.add(fn), offClick: fn => main.delete(fn) },
        HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} },
      } };
    });
    const page = await context.newPage();
    await page.clock.install({ time: new Date('2026-11-11T12:00:00+05:00') });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const counts = new Map();
    let externalFonts = 0, documents = 0, failedChunks = 0;
    const gameChunk = readdirSync(resolve(mainDist, 'assets')).find(name => name.startsWith('routes-') && name.endsWith('.js') && readFileSync(resolve(mainDist, 'assets', name), 'utf8').includes('SruGame'));
    assert.ok(gameChunk);
    let noteVersion = 1, noteBody = 'Original body', savedVersion;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (route.request().resourceType() === 'document') documents++;
      if (url.hostname === 'telegram.org') return route.fulfill({ contentType: 'text/javascript', body: '' });
      if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') externalFonts++;
      if (url.hostname !== '127.0.0.1') return route.abort();
      const path = url.pathname;
      if (path === '/assets/' + gameChunk && failedChunks > 0) {
        failedChunks--;
        return route.fulfill({ status: 404, body: 'Not found' });
      }
      if (!path.startsWith('/api/') && !path.startsWith('/docgen/api/')) return route.continue();
      counts.set(path, (counts.get(path) || 0) + 1);
      let data;
      if (path === '/api/v1/auth/telegram') data = { token: 'fixture-only', me };
      else if (path === '/api/v1/me') data = me;
      else if (path === '/api/v1/config') data = { bot_url: 'https://t.me/srunal_bot' };
      else if (path === '/api/v1/feed') data = { posts: [], next_before: null };
      else if (path === '/api/v1/apps/day/status') data = { linked: true, configured: true, builtin: true, import_available: true };
      else if (path === '/api/v1/apps/day/events') data = { events: events.filter(event => Date.parse(event.starts_at) >= Date.parse(url.searchParams.get('from')) && Date.parse(event.starts_at) < Date.parse(url.searchParams.get('to'))) };
      else if (path === '/api/v1/notes/1') {
        if (route.request().method() === 'PATCH') savedVersion = route.request().postDataJSON().version;
        data = { id: '1', title: 'Test note', body: noteBody, version: noteVersion, mine: true, updated_at: new Date().toISOString() };
      } else if (path === '/api/v1/notes') data = { notes: [] };
      else if (path === '/api/v1/people') data = { people: [] };
      else if (path === '/docgen/api/auth/me') data = { chatId: 42, name: 'UX test' };
      else if (path === '/docgen/api/me/orders') data = { orders: [], counts: {} };
      else if (path === '/docgen/api/reviews') data = [];
      else if (path === '/docgen/api/settings') data = { maintenance: false, support: 'srunal_bot', requisites: {}, kaspiPayLink: '' };
      else if (path === '/docgen/api/products') data = { products: [] };
      else if (path === '/docgen/api/quote') data = { total: 1000, lines: [] };
      else return route.fulfill({ status: 404, json: { error: { code: 'fixture_not_found', message: 'Test fixture' } } });
      return route.fulfill({ json: data });
    });
    const back = async () => {
      assert.equal(await page.evaluate(() => window.__backVisible), true);
      assert.equal(await page.evaluate(() => window.__backListeners()), 1);
      await page.evaluate(() => window.__nativeBack());
    };
    const gesture = async ({ selector = 'main', dx = 0, dy = 180, cancel = false, multi = false } = {}) => {
      await page.evaluate(({ selector, dx, dy, cancel, multi }) => {
        const el = document.querySelector(selector);
        const touch = (x, y, id = 1) => new Touch({ identifier: id, target: el, clientX: x, clientY: y });
        const send = (type, touches) => el.dispatchEvent(new TouchEvent(type, { touches, changedTouches: [touch(90 + dx, 130 + dy)], bubbles: true, cancelable: true }));
        send('touchstart', [touch(90, 130)]);
        send('touchmove', [touch(90 + dx, 130 + dy)]);
        if (multi) send('touchstart', [touch(90 + dx, 130 + dy), touch(100, 140, 2)]);
        send(cancel ? 'touchcancel' : 'touchend', []);
      }, { selector, dx, dy, cancel, multi });
    };
    const until = async fn => { await page.waitForFunction(fn); };
    const pull = async options => { await page.evaluate(() => window.scrollTo(0, 0)); await gesture(options); await page.locator('[data-pull-refresh]').waitFor({ state: 'hidden' }); };

    await page.goto(base + '/feed');
    await page.getByRole('button', { name: 'Назад', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__swipesDisabled), true);
    await back();
    assert.equal(new URL(page.url()).pathname, '/feed');
    await page.getByRole('button', { name: /Написать пост/ }).click();
    await page.locator('textarea').fill('Unsaved post');
    const feedCount = counts.get('/api/v1/feed');
    await pull();
    assert.equal(counts.get('/api/v1/feed'), feedCount + 1);
    assert.equal(await page.locator('textarea').inputValue(), 'Unsaved post');
    for (const options of [{ dy: 40 }, { dy: -50 }, { dx: 180, dy: 20 }, { cancel: true }, { multi: true }, { selector: 'textarea' }]) await pull(options);
    assert.equal(counts.get('/api/v1/feed'), feedCount + 1);
    await page.evaluate(() => {
      const box = document.createElement('div'); box.id = 'nested';
      box.style.cssText = 'height:100px;overflow-y:auto'; box.innerHTML = '<div style="height:2000px">Nested scroll</div>';
      document.body.append(box); box.scrollTop = 50;
    });
    await pull({ selector: '#nested > div' });
    assert.equal(counts.get('/api/v1/feed'), feedCount + 1);
    await page.evaluate(() => window.scrollTo(0, 200));
    await gesture();
    assert.equal(counts.get('/api/v1/feed'), feedCount + 1);
    await page.evaluate(() => { document.querySelector('#nested').remove(); window.scrollTo(0, 0); });
    await page.locator('textarea').blur();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 350, y: 530 }] });
    for (let y = 550; y <= 710; y += 20) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 350, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.locator('[data-pull-refresh]').waitFor({ state: 'hidden' });
    assert.equal(counts.get('/api/v1/feed'), feedCount + 2);
    await cdp.detach();
    await back();
    assert.equal(await page.locator('textarea').count(), 0);

    await page.goto(base + '/calendar');
    await page.getByText('Today lesson', { exact: true }).waitFor();
    assert.equal(await page.getByText('Past lesson', { exact: true }).count(), 0);
    assert.equal((await page.locator('body').innerText()).includes('Часовой пояс устройства'), false);
    assert.equal(await page.getByRole('button', { name: 'Предыдущая неделя' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Показать прошлое' }).click();
    await page.getByText('Past lesson', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Предыдущая неделя' }).click();
    await page.getByText('Archived lesson', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Скрыть прошлое' }).click();
    await page.getByText('Today lesson', { exact: true }).waitFor();
    assert.equal(await page.getByText('Past lesson', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Создать событие', exact: true }).click();
    await page.getByLabel('Название события').fill('Unsaved event');
    await pull();
    assert.equal(await page.getByLabel('Название события').inputValue(), 'Unsaved event');
    await back();
    await page.getByText('Today lesson', { exact: true }).waitFor();
    await page.getByRole('button', { name: /Импорт.*расписания/ }).click();
    await back();
    await page.getByText('Today lesson', { exact: true }).waitFor();

    await page.goto(base + '/apps/notes/1');
    await page.getByRole('button', { name: 'Изменить', exact: true }).click();
    await page.locator('textarea').fill('My edited body');
    noteVersion = 2; noteBody = 'Changed by another tab';
    await pull();
    assert.equal(await page.locator('textarea').inputValue(), 'My edited body');
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/v1/notes/1') && response.request().method() === 'PATCH'),
      page.getByRole('button', { name: 'Сохранить', exact: true }).click(),
    ]);
    assert.equal(savedVersion, 1);

    for (const [path, parent, title] of [
      ['/apps/pulse', '/apps', 'SruPulse'], ['/apps/notes', '/apps', 'SruNotes'], ['/apps/split', '/apps', 'SruSplit'],
      ['/apps/tinder', '/apps', 'SruTinder'], ['/apps/game', '/apps', 'SruGame'],
      ['/apps/game/farm', '/apps/game'], ['/apps/game/aura', '/apps/game'],
      ['/apps/split/1/debts', '/apps/split/1', 'Долги'], ['/apps/split/1/receipts/1', '/apps/split/1', 'Чек'],
      ['/profile', '/feed', 'Профиль'],
    ]) {
      await page.goto(base + path);
      if (title) await page.getByRole('heading', { name: title, exact: true }).waitFor();
      else await page.locator(path.includes('farm') ? '.farm-app' : '.aura-app').waitFor();
      await until(() => window.__backVisible && window.__backListeners() === 1);
      await back();
      await page.waitForURL(base + parent, { timeout: 5000 }).catch(() => { throw new Error('Back from '+path+' reached '+page.url()+', expected '+parent); });
    }

    await page.goto(base + '/docgen/profile');
    await page.getByRole('button', { name: /Язык интерфейса/ }).click();
    await page.getByRole('dialog').waitFor();
    await back();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).pathname, '/docgen/profile');
    await back();
    await page.waitForURL(new RegExp(base + '/docgen/?$'));
    await page.getByRole('heading', { name: /^Привет,/ }).waitFor();
    await page.waitForFunction(() => !document.querySelector('main .animate-pulse'));
    const docCount = counts.get('/docgen/api/me/orders');
    await pull();
    assert.equal(counts.get('/docgen/api/me/orders'), docCount + 1);
    await back();
    await page.waitForURL(base + '/apps');

    await page.goto(base + '/docgen/new');
    await until(() => window.__backVisible && window.__backListeners() === 1);
    await page.evaluate(() => window.__nativeMain());
    await until(() => JSON.parse(localStorage.getItem('srunal.mini.draft'))?.step === 2);
    const quoteCount = counts.get('/docgen/api/quote');
    await pull();
    assert.equal(counts.get('/docgen/api/quote'), quoteCount + 1);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('srunal.mini.draft'))?.step), 2);
    await back();
    await until(() => JSON.parse(localStorage.getItem('srunal.mini.draft'))?.step === 1);
    assert.equal(new URL(page.url()).pathname, '/docgen/new');
    assert.equal(externalFonts, 0);
    const fonts = await page.evaluate(async () => {
      await document.fonts.load('16px Inter', 'ӘҒҚҢӨҰҮҺІ');
      await document.fonts.load('24px "Material Symbols Outlined"', 'sports_esports');
      const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d');
      ctx.font = '24px "Material Symbols Outlined"';
      return { kazakh: document.fonts.check('16px Inter', 'ӘҒҚҢӨҰҮҺІ'), icons: ['sports_esports', 'potted_plant', 'swords', 'favorite'].map(name => Math.round(ctx.measureText(name).width)) };
    });
    assert.equal(fonts.kazakh, true);
    assert.deepEqual(fonts.icons, [24, 24, 24, 24]);
    await page.goto(base + '/apps');
    await page.getByRole('heading', { name: 'Приложения', exact: true }).waitFor();
    const beforeRecovery = documents;
    failedChunks = 1;
    await page.getByRole('button', { name: /SruGame/ }).click();
    await page.getByRole('heading', { name: 'SruGame', exact: true }).waitFor();
    assert.equal(documents, beforeRecovery + 1);
    await page.goto(base + '/apps');
    await page.getByRole('heading', { name: 'Приложения', exact: true }).waitFor();
    const beforeRepeatedFailure = documents;
    failedChunks = 10;
    await page.getByRole('button', { name: /SruGame/ }).click();
    await page.getByText('Не удалось открыть экран', { exact: true }).waitFor();
    assert.equal(documents, beforeRepeatedFailure);
    failedChunks = 0;
    await page.getByRole('button', { name: 'Обновить', exact: true }).click();
    await page.getByRole('heading', { name: 'SruGame', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: mobile flows, local fonts, game chunk recovery without reload loops, preserved drafts and edit conflicts');
    await context.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
