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
  } finally {
    await browser.close();
  }
}

main().then(() => console.log('Startup, proxy error and retry, stable navigation, light and dark, RU/KK/EN: passed'))
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => server.close());
