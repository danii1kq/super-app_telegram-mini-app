// Production-build browser checks for the v0.4.3 Pluk release.
// Requires Playwright through NODE_PATH; all API and browser state is isolated.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require('playwright');

const dist = resolve(__dirname, '../dist');
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  let file = resolve(dist, '.' + path);
  if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(dist, 'index.html');
  res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream');
  res.end(readFileSync(file));
});

const me = {
  id: '42', public_name: 'Pluk test', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty',
  friends_visible: true, role: 'user', pinned_apps: [], pluk_launch: true,
  rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
};
const post = {
  id: '7', author_id: '99', author_name: 'Author', body: 'Direct post', audience: 'public',
  created_at: '2026-11-28T08:00:00Z', likes: 0, comments: 0, liked_by_me: false,
  views: 0, shares: 0, saved: false,
};

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  const report = { scenarios: [], performance: {} };
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await context.addInitScript(() => {
      const events = new Map();
      window.__plukRequests = [];
      window.__setActive = active => {
        window.Telegram.WebApp.isActive = active;
        events.get(active ? 'activated' : 'deactivated')?.forEach(fn => fn());
      };
      window.Telegram = { WebApp: {
        initData: 'fixture', initDataUnsafe: { user: { id: 42, first_name: 'Pluk test', language_code: 'ru' } },
        platform: 'android', version: '9.1', colorScheme: 'light', themeParams: {}, isActive: true,
        isVersionAtLeast: () => true, ready() {}, expand() {},
        onEvent(name, fn) { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn); },
        offEvent(name, fn) { events.get(name)?.delete(fn); },
        setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {},
        enableClosingConfirmation() {}, disableClosingConfirmation() {},
        HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} },
        BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
        MainButton: { setText() {}, show() {}, hide() {}, enable() {}, disable() {}, showProgress() {}, hideProgress() {}, onClick() {}, offClick() {} },
      } };
    });
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    const responses = [];
    let seen = false;
    let failNextPatch = true;
    let delayedFeed;
    let loginCount = 0;
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(request.url()));
    page.on('response', response => responses.push({ url: response.url(), status: response.status(), headers: response.headers() }));
    await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.route('**/api/v1/**', async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path === '/api/v1/auth/telegram') {
        loginCount++;
        return route.fulfill({ json: { token: 'fixture-' + loginCount, me: { ...me, pluk_launch: !seen } } });
      }
      if (path === '/api/v1/me/settings') {
        const body = route.request().postDataJSON();
        assert.deepEqual(body, { pluk_announcement_seen: true });
        if (failNextPatch) {
          failNextPatch = false;
          return route.fulfill({ status: 503, json: { error: { code: 'test_retry', message: 'retry' } } });
        }
        seen = true;
        return route.fulfill({ json: { ok: true } });
      }
      if (path === '/api/v1/feed') {
        if (delayedFeed) {
          const token = route.request().headers().authorization;
          await new Promise(resolve => setTimeout(resolve, 700));
          return route.fulfill({ json: { posts: [{ ...post, body: 'Old session: ' + token }], next_before: null } });
        }
        return route.fulfill({ json: { posts: [], next_before: null } });
      }
      if (path === '/api/v1/posts/7') return route.fulfill({ json: post });
      if (path === '/api/v1/posts/7/comments') return route.fulfill({ json: { comments: [], next_before: null } });
      return route.fulfill({ json: {} });
    });

    await page.goto(base + '/feed');
    await page.getByRole('heading', { name: 'В SruGame открылся Pluk', exact: true }).waitFor();
    assert.equal(requests.some(url => /PlukPage|room-city|pluk\.css/.test(url)), false, 'Pluk assets must not load before opening');
    report.scenarios.push('phone first normal entry; no Pluk resources');

    await page.getByRole('button', { name: 'Скрыть анонс Pluk' }).click();
    assert.equal(await page.getByRole('heading', { name: 'В SruGame открылся Pluk', exact: true }).count(), 0);
    await page.waitForFunction(() => performance.getEntriesByType('resource').filter(entry => entry.name.includes('/api/v1/me/settings')).length >= 2);
    assert.equal(seen, true, 'failed dismissal must retry in background');
    report.scenarios.push('dismiss immediately; background retry succeeds');

    await page.goto(base + '/feed');
    assert.equal(await page.getByRole('heading', { name: 'В SruGame открылся Pluk', exact: true }).count(), 0);
    report.scenarios.push('repeat login on another device has no card');

    await page.evaluate(() => { window.__forcePluk = true; });
    // Use a fresh fixture context for a direct link with an unseen announcement.
    const direct = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    await direct.addInitScript(() => {
      window.Telegram = { WebApp: {
        initData: 'fixture', initDataUnsafe: { user: { id: 42 }, start_param: 'feed_post_7' }, platform: 'android', version: '9.1',
        isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {},
        setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {},
        BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} },
      } };
    });
    const tablet = await direct.newPage();
    await tablet.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await tablet.route('**/api/v1/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'tablet', me } });
      if (path === '/api/v1/posts/7') return route.fulfill({ json: post });
      if (path === '/api/v1/feed') return route.fulfill({ json: { posts: [], next_before: null } });
      return route.fulfill({ json: {} });
    });
    await tablet.goto(base + '/?srunal_start=feed_post_7');
    await tablet.getByText('Direct post', { exact: true }).waitFor();
    assert.equal(await tablet.getByRole('heading', { name: 'В SruGame открылся Pluk', exact: true }).count(), 0);
    await tablet.goto(base + '/feed');
    assert.equal(await tablet.getByRole('heading', { name: 'В SruGame открылся Pluk', exact: true }).count(), 0, 'same-session return is not a new ordinary entry');
    report.scenarios.push('tablet direct post link; no card on same-session return');
    await direct.close();

    // A fresh ordinary entry can open the game and persist progress.
    const game = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await game.addInitScript(() => {
      const events = new Map();
      window.__setActive = active => { window.Telegram.WebApp.isActive = active; events.get(active ? 'activated' : 'deactivated')?.forEach(fn => fn()); };
      window.Telegram = { WebApp: {
        initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true,
        isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent(name, fn) { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn); }, offEvent(name, fn) { events.get(name)?.delete(fn); },
        setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {},
        BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} },
      } };
    });
    const play = await game.newPage();
    play.on('pageerror', error => errors.push(error.message));
    await play.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await play.route('**/api/v1/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'game', me } });
      if (path === '/api/v1/me/settings') return route.fulfill({ json: { ok: true } });
      if (path === '/api/v1/feed') return route.fulfill({ json: { posts: [], next_before: null } });
      return route.fulfill({ json: {} });
    });
    await play.goto(base + '/feed');
    await play.getByRole('button', { name: 'Перейти в Pluk' }).click();
    await play.getByRole('heading', { name: 'Плюк', exact: true }).waitFor();
    assert.equal(new URL(play.url()).pathname, '/apps/game/pluk');
    await play.getByRole('button', { name: 'Покормить', exact: true }).click();
    await play.waitForFunction(() => JSON.parse(localStorage.getItem('srunal:pluk:1:42') || '{}').meals > 0, { timeout: 15000 });
    const saved = await play.evaluate(() => JSON.parse(localStorage.getItem('srunal:pluk:1:42')));
    assert.ok(saved.meals > 0);
    await play.evaluate(() => window.__setActive(false));
    await play.waitForTimeout(150);
    await play.evaluate(() => window.__setActive(true));
    await play.reload();
    await play.getByRole('heading', { name: 'Плюк', exact: true }).waitFor();
    const restored = await play.evaluate(() => JSON.parse(localStorage.getItem('srunal:pluk:1:42')));
    assert.equal(restored.meals, saved.meals);
    report.scenarios.push('Pluk CTA, reduced-motion feeding, save restore, Telegram deactivate/activate');
    await game.close();

    // Delayed private response from the previous account must not enter the new cache.
    const switched = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await switched.addInitScript(() => {
      window.Telegram = { WebApp: {
        initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true,
        isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {},
        setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {},
        BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} },
      } };
    });
    const swap = await switched.newPage();
    let switchLogins = 0;
    let releaseOld;
    let markOldStarted;
    const oldGate = new Promise(resolve => { releaseOld = resolve; });
    const oldStarted = new Promise(resolve => { markOldStarted = resolve; });
    await swap.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await swap.route('**/api/v1/**', async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path === '/api/v1/auth/telegram') {
        switchLogins++;
        const account = switchLogins === 1 ? '100' : '200';
        return route.fulfill({ json: { token: 'account-' + account, me: { ...me, id: account, pluk_launch: false } } });
      }
      if (path === '/api/v1/feed') {
        const mode = url.searchParams.get('mode');
        if (switchLogins === 1 && mode === 'friends') {
          return route.fulfill({ status: 401, json: { error: { code: 'session_expired', message: 'expired' } } });
        }
        if (switchLogins === 1) {
          markOldStarted();
          await oldGate;
          return route.fulfill({ json: { posts: [{ ...post, body: 'Old session response' }], next_before: null } }).catch(() => {});
        }
        return route.fulfill({ json: { posts: [{ ...post, body: 'New session response' }], next_before: null } });
      }
      return route.fulfill({ json: {} });
    });
    await swap.goto(base + '/feed');
    await oldStarted;
    await swap.getByRole('button', { name: 'Друзья', exact: true }).click();
    await swap.getByRole('button', { name: 'Повторить', exact: true }).click();
    await swap.getByText('New session response', { exact: true }).waitFor();
    releaseOld();
    await swap.waitForTimeout(400);
    assert.equal(await swap.getByText('Old session response', { exact: true }).count(), 0);
    assert.equal(await swap.getByText('New session response', { exact: true }).count(), 1);
    report.scenarios.push('expired session and delayed old response cannot mutate new account');
    await switched.close();

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metrics = await cdp.send('Performance.getMetrics');
    const picked = Object.fromEntries(metrics.metrics.filter(item => ['TaskDuration', 'JSHeapUsedSize', 'JSHeapTotalSize', 'Nodes'].includes(item.name)).map(item => [item.name, item.value]));
    report.performance = { requests: requests.length, responses: responses.length, ...picked };
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(report, null, 2));
    console.log('PASS: Pluk release browser scenarios');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
