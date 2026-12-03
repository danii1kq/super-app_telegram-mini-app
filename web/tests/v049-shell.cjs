const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { extname, resolve, sep } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');

const dist = resolve(__dirname, '../dist');
const screenshots = process.env.SRUNAL_SCREENSHOTS;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  let file = resolve(dist, '.' + path);
  if (file !== dist && !file.startsWith(dist + sep)) return res.writeHead(403).end();
  if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(dist, 'index.html');
  const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2' };
  res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
  res.end(readFileSync(file));
});

async function checkFeedPhotos(browser, base) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jaxQAAAAASUVORK5CYII=', 'base64');
  const post = (id, audience) => ({
    id, author_id: '42', author_name: 'Fixture', audience, body: `Photo post ${id}`,
    created_at: '2026-12-04T08:00:00Z', likes: 0, comments: 0, liked_by_me: false, views: 0, saved: true,
    attachment: { id, kind: 'image', mime: 'image/png', width: 320, height: 100, size: image.length },
  });
  const posts = [post('1', 'public'), post('2', 'followers'), post('3', 'public')];
  const requests = [];
  let denied = false;
  let account = '42';
  let expire = false;
  let offlineOnce = true;
  let allowPrivate;
  let gate;
  await page.addInitScript(() => {
    localStorage.setItem('srunal.lang', 'en');
    const revoke = URL.revokeObjectURL;
    window.__revocations = [];
    URL.revokeObjectURL = url => {
      window.__revocations.push(url);
      sessionStorage.setItem('fixtureRevocations', JSON.stringify(window.__revocations));
      revoke(url);
    };
    window.Telegram = { WebApp: { initData: 'fixture', platform: 'android', version: '9.1', isActive: true,
      ready() {}, expand() {}, onEvent() {}, offEvent() {}, isVersionAtLeast: () => false } };
  });
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: account, me: {
      id: account, public_name: 'Fixture', lang: 'en', theme: 'light', timezone: 'Asia/Almaty', role: 'user',
      rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
    } } });
    if (path === '/api/v1/feed') return route.fulfill({ json: { posts, next_before: null } });
    if (path === '/api/v1/posts/1') return route.fulfill({ json: posts[0] });
    if (path.endsWith('/comments')) return route.fulfill({ json: { comments: [], next_before: null } });
    if (path.endsWith('/avatar')) return route.fulfill({ status: 404 });
    if (path.startsWith('/api/v1/attachments/')) {
      const id = path.split('/').at(-1);
      const method = route.request().method();
      requests.push({ id, method, bytes: 0 });
      const record = requests.at(-1);
      if (id === '2' && gate) await gate;
      if (id === '2' && expire && route.request().headers().authorization === 'Bearer 42') return route.fulfill({ status: 401 });
      if (id === '2' && denied) return route.fulfill({ status: 404 });
      if (method === 'HEAD') return route.fulfill({ status: 204 });
      if (id === '3' && offlineOnce) {
        offlineOnce = false;
        return route.fulfill({ status: 503, body: '<html>Retry</html>' });
      }
      record.bytes = image.length;
      return route.fulfill({ body: image, contentType: 'image/png' });
    }
    return route.fulfill({ json: {} });
  });
  const card = id => page.locator('article').filter({ hasText: `Photo post ${id}` });
  const photo = id => card(id).locator('img[src^="blob:"]');
  const count = (id, method) => requests.filter(row => row.id === id && row.method === method).length;
  const tab = name => page.locator('[data-bottom-navigation]').locator(`a[href="/${name}"]`);
  try {
    await page.goto(base + '/profile/collections');
    await page.waitForURL('**/feed?view=saved');
    await photo('1').waitFor();
    await photo('2').waitFor();
    const firstURL = await photo('1').getAttribute('src');
    const privateURL = await photo('2').getAttribute('src');
    const retryCard = card('3');
    await retryCard.scrollIntoViewIfNeeded();
    await retryCard.getByText('Could not load photo', { exact: true }).waitFor();
    await retryCard.getByRole('button', { name: 'Retry', exact: true }).click();
    await photo('3').waitFor();
    const beforeReturn = requests.length;

    await tab('calendar').click();
    await page.waitForURL('**/calendar');
    gate = new Promise(resolve => { allowPrivate = resolve; });
    const head = page.waitForRequest(request => request.method() === 'HEAD' && request.url().endsWith('/attachments/2'));
    await tab('feed').click();
    await head;
    await photo('1').waitFor();
    assert.equal(await photo('1').getAttribute('src'), firstURL);
    assert.equal(await photo('2').count(), 0);
    allowPrivate();
    gate = undefined;
    await photo('2').waitFor();
    assert.equal(await photo('2').getAttribute('src'), privateURL);

    await card('1').getByRole('button', { name: 'Open photo' }).click();
    await page.waitForURL('**/posts/1');
    await card('1').getByRole('button', { name: 'Open photo' }).click();
    const viewer = page.getByRole('dialog');
    await viewer.locator('img[src^="blob:"]').waitFor();
    assert.equal(await viewer.locator('img').getAttribute('src'), firstURL);
    await viewer.getByRole('button', { name: 'Close', exact: true }).click();
    await tab('feed').click();
    await photo('1').waitFor();
    assert.equal(count('1', 'GET'), 1);
    assert.equal(count('2', 'GET'), 1);
    assert.equal(requests.slice(beforeReturn).reduce((sum, row) => sum + row.bytes, 0), 0);
    console.log(JSON.stringify({ returnPhotoGETs: 0, returnPhotoBodyBytes: 0, cachedPhotos: 3, fixturePhotoBytes: image.length }));

    await tab('calendar').click();
    await page.waitForURL('**/calendar');
    denied = true;
    await tab('feed').click();
    await card('2').getByText('Photo unavailable', { exact: true }).waitFor();
    assert.equal(await photo('2').count(), 0);
    assert.ok(await page.evaluate(url => window.__revocations.includes(url), privateURL));

    await page.reload();
    await photo('1').waitFor();
    assert.equal(count('1', 'GET'), 2);
    assert.ok(await page.evaluate(url => JSON.parse(sessionStorage.getItem('fixtureRevocations')).includes(url), firstURL));

    await tab('calendar').click();
    await page.waitForURL('**/calendar');
    expire = true;
    denied = false;
    account = '43';
    await tab('feed').click();
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await photo('1').waitFor();
    assert.equal(count('1', 'GET'), 3);
  } finally {
    allowPrivate?.();
    await page.close();
  }
}

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    for (const [lang, theme, retry] of [['ru', 'light', 'Повторить'], ['kk', 'dark', 'Қайталау'], ['en', 'light', 'Retry']]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: lang === 'en' ? 'reduce' : 'no-preference' });
      page.setDefaultTimeout(8000);
      await page.addInitScript(({ lang, theme }) => {
        localStorage.setItem('srunal.lang', lang);
        localStorage.setItem('srunal.theme', theme);
        window.Telegram = { WebApp: {
          initData: 'fixture', platform: 'android', version: '9.1', isActive: true,
          ready() {}, expand() {}, onEvent() {}, offEvent() {}, isVersionAtLeast: () => false,
        } };
      }, { lang, theme });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      let logins = 0;
      let feeds = 0;
      let publications = 0;
      const post = { id: '1', author_id: '42', author_name: 'Fixture', body: 'Fixture post', audience: 'public',
        created_at: '2026-12-03T08:00:00Z', likes: 0, comments: 0, liked_by_me: false, views: 0, shares: 0, saved: false };
      let unlock;
      const gate = new Promise(resolve => { unlock = resolve; });
      const me = { id: '42', public_name: 'Fixture', lang, theme, timezone: 'Asia/Almaty', role: 'user',
        rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
      await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
      await page.route('**/api/v1/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/v1/auth/telegram' && ++logins === 1) {
          await gate;
          return route.fulfill({ status: 503, body: '<html>Proxy unavailable</html>', contentType: 'text/html' });
        }
        if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'fixture', me } });
        if (path === '/api/v1/feed') {
          feeds++;
          return route.fulfill({ json: { posts: [post], next_before: null } });
        }
        if (path === '/api/v1/posts/1') {
          publications++;
          return route.fulfill({ json: post });
        }
        if (path === '/api/v1/posts/1/comments') return route.fulfill({ json: { comments: [], next_before: null } });
        if (path.endsWith('/avatar')) return route.fulfill({ status: 404, body: '' });
        if (path === '/api/v1/me/today') return route.fulfill({ json: { date: '2026-12-03', events: [], unread: 0, deadlines: [], reminders: [] } });
        return route.fulfill({ json: {} });
      });
      await page.goto(base + '/feed');
      await page.waitForFunction((language) => document.documentElement.lang === language && Boolean(document.querySelector('.load-frame')), lang);
      assert.equal(await page.locator('html').getAttribute('data-scheme'), theme);
      assert.equal(await page.locator('.boot-mark, .boot-bar').count(), 0);
      if (screenshots) await page.screenshot({ path: resolve(screenshots, `startup-${lang}-${theme}.png`) });
      unlock();
      await page.getByRole('button', { name: retry, exact: true }).click();
      const tabbar = page.locator('[data-bottom-navigation]');
      await tabbar.waitFor();
      await page.getByText('Fixture post', { exact: true }).waitFor();
      const tabs = await tabbar.elementHandle();
      const today = tabbar.locator('a[href="/today"]');
      await today.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL('**/today');
      assert.equal(await tabs.evaluate(node => node === document.querySelector('[data-bottom-navigation]')), true);
      assert.equal(await today.evaluate(node => document.activeElement === node), true);
      await tabbar.locator('a[href="/feed"]').click();
      await page.waitForURL('**/feed');
      if (lang === 'en') {
        await page.locator('article a[href="/posts/1"]').press('Enter');
        await page.waitForURL('**/posts/1');
        await page.getByText('Fixture post', { exact: true }).waitFor();
        await page.waitForFunction(() => {
          const screen = document.querySelector('.route-detail main');
          return screen && getComputedStyle(screen).animationName === 'none';
        });
        await page.goBack();
        await page.getByText('Fixture post', { exact: true }).waitFor();
        await page.goto(base + '/feed?srunal_start=feed_post_1');
        await page.waitForURL('**/posts/1');
        await page.getByText('Fixture post', { exact: true }).waitFor();
        await page.locator('#comments-1').waitFor();
        assert.equal(publications, 2);
      }
      assert.equal(feeds, 1);
      assert.deepEqual(errors, []);
      await page.close();
    }
    await checkFeedPhotos(browser, base);
  } finally {
    await browser.close();
  }
}

main().then(() => console.log('Startup, proxy error and retry, stable navigation, light and dark, RU/KK/EN: passed'))
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => server.close());
