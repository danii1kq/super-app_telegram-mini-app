// Compare production v0.4.2 and the working v0.4.3 build on identical fixtures.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require('playwright');

const root = resolve(__dirname, '../..');
const currentDist = resolve(root, 'web/dist');
const baselineDist = resolve(root, '../srunal-v042-benchmark/web/dist');
const output = resolve(root, 'docs/performance-v0.4.3.json');
const me = { id: '42', public_name: 'Benchmark', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: [], pluk_launch: false, rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const posts = Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1), author_id: '99', author_name: 'Author', body: 'Same benchmark post ' + (i + 1), audience: 'public', created_at: '2026-11-28T08:00:00Z', likes: 0, comments: 0, liked_by_me: false, views: 0, shares: 0, saved: false }));
const events = [{ id: '1', title: 'Benchmark event', starts_at: '2026-11-28T12:00:00+05:00', ends_at: '2026-11-28T13:00:00+05:00', all_day: false, editable: true, version: 1 }];

function serve(dist) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = resolve(dist, '.' + path);
    if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403).end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(dist, 'index.html');
    const body = readFileSync(file);
    res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream');
    res.setHeader('Content-Length', body.length);
    res.end(body);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port })));
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

async function main() {
  const baseline = await serve(baselineDist);
  const current = await serve(currentDist);
  const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  const report = { environment: { browser: await browser.version(), viewport: { width: 390, height: 844 }, network: { latencyMs: 40, downloadKbps: 1600, uploadKbps: 750 }, runsPerVersion: 25, posts: posts.length }, versions: {}, pluk: {} };
  try {
    for (const [name, target] of [['v0.4.2', baseline], ['v0.4.3-working', current]]) {
      const runs = [];
      let observerCounts;
      for (let run = 0; run < 25; run++) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        await context.addInitScript(() => {
          window.__observerCounts = { intersection: 0, resize: 0 };
          const NativeIntersection = window.IntersectionObserver;
          const NativeResize = window.ResizeObserver;
          if (NativeIntersection) window.IntersectionObserver = class extends NativeIntersection { constructor(...args) { super(...args); window.__observerCounts.intersection++; } };
          if (NativeResize) window.ResizeObserver = class extends NativeResize { constructor(...args) { super(...args); window.__observerCounts.resize++; } };
          window.Telegram = { WebApp: {
            initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true,
            isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {},
            BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} },
          } };
        });
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 1600 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
        await cdp.send('Performance.enable');
        let bytes = 0;
        let feedRequests = 0;
        let todayRequests = 0;
        cdp.on('Network.loadingFinished', event => { bytes += event.encodedDataLength; });
        page.on('request', request => {
          const url = new URL(request.url());
          if (url.pathname === '/api/v1/feed') feedRequests++;
          if (url.pathname === '/api/v1/me/today') todayRequests++;
        });
        await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
        await page.route('**/api/v1/**', route => {
          const path = new URL(route.request().url()).pathname;
          if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'benchmark', me } });
          if (path === '/api/v1/feed') return route.fulfill({ json: { posts, next_before: null } });
          if (path === '/api/v1/me/today') return route.fulfill({ json: { date: '2026-11-28', events, meetings: [], deadlines: [], unread: 0, builtin_calendar: true, reminders: [] } });
          if (path.includes('/avatar')) return route.fulfill({ status: 404, body: '' });
          return route.fulfill({ json: {} });
        });
        const started = Date.now();
        await page.goto(target.base + '/feed', { waitUntil: 'domcontentloaded' });
        await page.locator('article').first().waitFor();
        await page.waitForFunction(() => document.querySelectorAll('article').length === 20);
        const readyMs = Date.now() - started;
        await page.waitForTimeout(250);
        const metrics = await cdp.send('Performance.getMetrics');
        const values = Object.fromEntries(metrics.metrics.map(item => [item.name, item.value]));
        observerCounts = await page.evaluate(() => window.__observerCounts);
        runs.push({ readyMs, bytes, taskDurationMs: (values.TaskDuration || 0) * 1000, scriptDurationMs: (values.ScriptDuration || 0) * 1000, heapUsedBytes: values.JSHeapUsedSize, feedRequests, todayRequests });
        await context.close();
      }
      report.versions[name] = {
        p95OpenMs: percentile(runs.map(run => run.readyMs), .95),
        medianOpenMs: percentile(runs.map(run => run.readyMs), .5),
        meanTransferredBytes: Math.round(runs.reduce((sum, run) => sum + run.bytes, 0) / runs.length),
        meanTaskDurationMs: runs.reduce((sum, run) => sum + run.taskDurationMs, 0) / runs.length,
        meanScriptDurationMs: runs.reduce((sum, run) => sum + run.scriptDurationMs, 0) / runs.length,
        meanHeapUsedBytes: Math.round(runs.reduce((sum, run) => sum + run.heapUsedBytes, 0) / runs.length),
        feedRequestsPerRun: [...new Set(runs.map(run => run.feedRequests))],
        todayRequestsPerRun: [...new Set(runs.map(run => run.todayRequests))],
        observerCounts,
        runs,
      };
    }

    // Today uses one screen request in both builds.
    for (const [name, target] of [['v0.4.2', baseline], ['v0.4.3-working', current]]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await context.addInitScript(() => { window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} } } }; });
      const page = await context.newPage();
      let today = 0;
      await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
      await page.route('**/api/v1/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/v1/me/today') today++;
        if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'benchmark', me } });
        if (path === '/api/v1/me/today') return route.fulfill({ json: { date: '2026-11-28', events, meetings: [], deadlines: [], unread: 0, builtin_calendar: true, reminders: [] } });
        if (path === '/api/v1/feed') return route.fulfill({ json: { posts: [], next_before: null } });
        return route.fulfill({ json: {} });
      });
      await page.goto(target.base + '/today');
      await page.getByText('Benchmark event', { exact: true }).waitFor();
      await page.waitForTimeout(100);
      report.versions[name].todayScreenRequests = today;
      await context.close();
    }

    // Pluk lifecycle and frame cost on the current build only.
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await context.addInitScript(() => {
      window.__raf = { requested: 0, cancelled: 0, pending: new Set() };
      const request = window.requestAnimationFrame.bind(window);
      const cancel = window.cancelAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => { const id = request(time => { window.__raf.pending.delete(id); callback(time); }); window.__raf.requested++; window.__raf.pending.add(id); return id; };
      window.cancelAnimationFrame = id => { window.__raf.cancelled++; window.__raf.pending.delete(id); return cancel(id); };
      const events = new Map();
      window.__setActive = active => { window.Telegram.WebApp.isActive = active; events.get(active ? 'activated' : 'deactivated')?.forEach(fn => fn()); };
      window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent(name, fn) { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn); }, offEvent(name, fn) { events.get(name)?.delete(fn); }, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} } } };
    });
    const page = await context.newPage();
    await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    await page.route('**/api/v1/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'benchmark', me } });
      if (path === '/api/v1/feed') return route.fulfill({ json: { posts: [], next_before: null } });
      return route.fulfill({ json: {} });
    });
    await page.goto(current.base + '/apps/game/pluk');
    await page.locator('canvas').waitFor();
    await page.waitForTimeout(500);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const before = await cdp.send('Performance.getMetrics');
    const frame = await page.evaluate(() => new Promise(resolve => {
      const deltas = [];
      let previous;
      function tick(now) { if (previous) deltas.push(now - previous); previous = now; if (deltas.length < 120) requestAnimationFrame(tick); else resolve(deltas); }
      requestAnimationFrame(tick);
    }));
    const after = await cdp.send('Performance.getMetrics');
    const metric = (metrics, name) => metrics.metrics.find(item => item.name === name)?.value || 0;
    await page.evaluate(() => window.__setActive(false));
    await page.waitForTimeout(100);
    const hidden = await page.evaluate(() => ({ pending: window.__raf.pending.size, active: document.querySelector('.pluk-page')?.dataset.active }));
    report.pluk = { frameP95Ms: percentile(frame, .95), frameMedianMs: percentile(frame, .5), taskDurationOver120FramesMs: (metric(after, 'TaskDuration') - metric(before, 'TaskDuration')) * 1000, heapUsedBytes: metric(after, 'JSHeapUsedSize'), hidden };
    assert.equal(hidden.pending, 0, 'Pluk must leave no RAF after Telegram deactivation');
    await context.close();

    mkdirSync(resolve(root, 'docs'), { recursive: true });
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ versions: Object.fromEntries(Object.entries(report.versions).map(([key, value]) => [key, { ...value, runs: undefined }])), pluk: report.pluk, output }, null, 2));
  } finally {
    await browser.close();
    await Promise.all([baseline.server, current.server].map(server => new Promise(resolve => server.close(resolve))));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
