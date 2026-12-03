const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { existsSync, readFileSync } = require('node:fs');
const { extname, resolve, sep } = require('node:path');
const { chromium } = require('playwright');

const dist = resolve(__dirname, '../dist');
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  let file = resolve(dist, '.' + path);
  if (file !== dist && !file.startsWith(dist + sep)) return response.writeHead(403).end();
  if (file === dist || !existsSync(file)) file = resolve(dist, 'index.html');
  const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2' };
  response.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
  response.end(readFileSync(file));
});

const created_at = '2026-12-03T10:00:00Z';
const post = { id: '1', author_id: '42', author_name: 'Ada', body: 'Fixture post', audience: 'public', created_at,
  likes: 0, comments: 2, liked_by_me: false, views: 0, saved: true };
const root = { id: '10', post_id: '1', author_id: '42', author_name: 'Ada', body: 'Parent comment', created_at, reply_count: 1 };
const reply = { id: '11', post_id: '1', author_id: '42', author_name: 'Ada', body: 'Nested reply to find', created_at, reply_to_id: '10' };
const hit = (id, name = 'Ada') => ({
  comment_id: String(id), post_id: '1', author_name: name, created_at,
  snippet: { before: 'Nested ', match: 'reply', after: ' to find' },
});
const first = Array.from({ length: 20 }, (_, i) => hit(42 - i));
const second = [hit(11), ...Array.from({ length: 9 }, (_, i) => hit(9 - i))];

async function exercise(browser, base, native) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(native => {
    localStorage.setItem('srunal.lang', 'en');
    window.Telegram = { WebApp: {
      initData: 'fixture', platform: 'android', version: '9.1', isActive: true,
      ready() {}, expand() {}, onEvent() {}, offEvent() {}, isVersionAtLeast: () => native,
      BackButton: {
        show() {}, hide() {},
        onClick(callback) { window.__nativeBack = callback; },
        offClick(callback) { if (window.__nativeBack === callback) delete window.__nativeBack; },
      },
    } };
  }, native);
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  let failures = native ? 0 : 2;
  let expired = false;
  let account = '42';
  let hidden = false;
  const searches = [];
  const me = { public_name: 'Ada', lang: 'en', theme: 'light', timezone: 'Asia/Almaty', role: 'user',
    rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const params = url.searchParams;
    switch (url.pathname) {
      case '/api/v1/auth/telegram': return route.fulfill({ json: { me: { ...me, id: account }, token: account } });
      case '/api/v1/feed': return route.fulfill({ json: { posts: [post], next_before: null } });
      case '/api/v1/feed/comments/search':
        searches.push([params.get('q'), params.get('mode'), params.get('before')]);
        if (expired && route.request().headers().authorization === 'Bearer 42') {
          return route.fulfill({ status: 401, json: { code: 'unauthorized' } });
        }
        if (route.request().headers().authorization === 'Bearer 43') {
          return route.fulfill({ json: { items: [hit(99, 'Second account')], next_before: null } });
        }
        if (failures > 0) {
          failures--;
          return route.fulfill({ status: 503, body: '<html>Try again</html>' });
        }
        if (params.get('before')) {
          await new Promise(resolve => setTimeout(resolve, 300));
          return route.fulfill({ json: { items: second.filter(item => !hidden || item.comment_id !== '11'), next_before: null } });
        }
        return route.fulfill({ json: { items: first, next_before: '23' } });
      case '/api/v1/posts/1': return route.fulfill({ json: post });
      case '/api/v1/posts/1/comments':
        if (params.get('view') === 'focus' && hidden) return route.fulfill({ status: 404, json: { code: 'not_found' } });
        return route.fulfill({ json: { comments: params.get('view') === 'focus' ? [root, reply] :
          params.get('view') === 'branch' ? [reply] : [root], next_before: null } });
      default:
        if (url.pathname.endsWith('/avatar')) return route.fulfill({ status: 404 });
        return route.fulfill({ json: {} });
    }
  });
  try {
    await page.goto(base + '/feed');
    await page.getByText(post.body, { exact: true }).waitFor();
    assert.deepEqual(searches, []);
    await page.getByRole('button', { name: 'Saved', exact: true }).click();
    await page.waitForURL('**/feed?view=saved');
    const input = page.getByRole('searchbox');
    await input.fill('rep');
    await page.getByRole('button', { name: 'Comments', exact: true }).click();
    await input.fill('repl');
    await input.fill('reply');
    if (!native) await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.locator('#comment-search-42 mark').waitFor();
    assert.deepEqual(new Set(searches.map(([q, mode]) => q + ':' + mode)), new Set(['reply:saved']));
    await page.getByRole('button', { name: 'Load more', exact: true }).click();
    const target = page.locator('#comment-search-11');
    await target.evaluate(node => node.scrollIntoView({ block: 'center' }));
    const offset = await target.evaluate(node => node.getBoundingClientRect().top);
    await target.click();
    await page.waitForURL('**/posts/1?comment=11');
    await page.locator('#discussion-comment-11[data-highlight=true]').waitFor();
    const back = () => native ? page.evaluate(() => window.__nativeBack()) : page.getByRole('button', { name: 'Back', exact: true }).click();
    await back();
    await page.waitForURL(url => url.pathname === '/feed' && url.searchParams.get('search') === 'comments' &&
      url.searchParams.get('q') === 'reply' && url.searchParams.get('view') === 'saved');
    await page.waitForFunction(() => document.activeElement?.id === 'comment-search-11');
    assert.ok(Math.abs(await target.evaluate(node => node.getBoundingClientRect().top) - offset) <= 2);

    hidden = true;
    await target.click();
    await page.getByText('Comment unavailable', { exact: true }).waitFor();
    await back();
    await page.locator('#comment-search-9').waitFor();
    assert.equal(await target.count(), 0);

    if (!native) {
      expired = true;
      account = '43';
      await input.fill('reply again');
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await page.getByText('Second account', { exact: true }).waitFor();
      assert.equal(await page.locator('#comment-search-42').count(), 0);
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error({ native, url: page.url(), searches, errors, screen: await page.locator('main').allTextContents() });
    throw error;
  } finally {
    await page.close();
  }
}

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    await exercise(browser, base, false);
    await exercise(browser, base, true);
    console.log('Comment search, network retry, exact reply, scroll restoration, Telegram Back and account change: passed');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
