// Compare both production builds with the same fixtures, browser, network and content encoding.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } = require('node:fs');
const { dirname, resolve, sep, extname } = require('node:path');
const { platform, arch } = require('node:os');
const { chromium } = require('playwright');

const root = resolve(__dirname, '../..');
const { values } = require('node:util').parseArgs({ options: {
  baseline: { type: 'string', default: 'tmp/v048-reference' },
  candidate: { type: 'string', default: 'web/dist' },
  'baseline-label': { type: 'string', default: 'v0.4.8' },
  'candidate-label': { type: 'string', default: 'v0.4.9' },
  reference: { type: 'string' },
  'reference-label': { type: 'string' },
  output: { type: 'string', default: 'docs/performance-v0.4.9.json' },
  runs: { type: 'string', default: '25' },
  recordings: { type: 'string' },
} });
const sampleCount = Number(values.runs);
assert.ok(Number.isInteger(sampleCount) && sampleCount > 0);
assert.equal(Boolean(values.reference), Boolean(values['reference-label']));
const output = resolve(root, values.output);
const me = { id: '42', public_name: 'Benchmark', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: [], rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const posts = Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1), author_id: '99', author_name: 'Author', body: 'Same benchmark post ' + (i + 1), audience: 'public', created_at: '2026-11-28T08:00:00Z', likes: 0, comments: 0, liked_by_me: false, views: 0, shares: 0, saved: false }));
const events = [{ id: '1', title: 'Benchmark event', starts_at: '2026-11-28T12:00:00+05:00', ends_at: '2026-11-28T13:00:00+05:00', all_day: false, editable: true, version: 1 }];

function serve(dist) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = resolve(dist, '.' + path);
    if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403).end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(dist, 'index.html');
    const accepted = (req.headers['accept-encoding'] ?? '').split(',').map(item => item.trim());
    const encoding = [['br', '.br'], ['gzip', '.gz']].find(([name, suffix]) => accepted.includes(name) && existsSync(file + suffix));
    const body = readFileSync(encoding ? file + encoding[1] : file);
    if (encoding) res.setHeader('Content-Encoding', encoding[0]);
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
  const baseline = await serve(resolve(root, values.baseline));
  const current = await serve(resolve(root, values.candidate));
  const reference = values.reference && await serve(resolve(root, values.reference));
  const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  const report = { environment: { browser: await browser.version(), node: process.version, platform: platform(), arch: arch(), viewport: { width: 390, height: 844 }, network: { latencyMs: 40, downloadKbps: 1600, uploadKbps: 750 }, encoding: 'br/gzip when available', runsPerScenario: sampleCount, posts: posts.length }, versions: {} };
  try {
    const targets = [[values['baseline-label'], baseline], [values['candidate-label'], current]];
    if (reference) targets.splice(1, 0, [values['reference-label'], reference]);
    for (const [name] of targets) report.versions[name] = {};
    for (const scenario of ['feed', 'postLink']) {
      const samples = new Map(targets.map(([name]) => [name, []]));
      // Rotate order so browser warm-up and host load affect every build.
      for (let run = 0; run < sampleCount; run++) {
        const offset = run % targets.length;
        for (const [name, target] of [...targets.slice(offset), ...targets.slice(0, offset)]) {
          const recordVideo = run === 0 && values.recordings ? { dir: resolve(root, values.recordings, name, scenario), size: { width: 390, height: 844 } } : undefined;
          const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, recordVideo });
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
          page.setDefaultTimeout(15_000);
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 1600 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
          await cdp.send('Performance.enable');
          let bytes = 0;
          let requests = 0;
          let feedRequests = 0;
          let todayRequests = 0;
          let zenRequests = 0;
          cdp.on('Network.loadingFinished', event => { bytes += event.encodedDataLength; });
          page.on('request', request => {
            requests++;
            const url = new URL(request.url());
            if (url.pathname === '/api/v1/feed') feedRequests++;
            if (url.pathname === '/api/v1/me/today') todayRequests++;
            if (url.pathname.includes('/sruzen') || url.pathname.includes('ZenChatPage')) zenRequests++;
          });
          await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
          await page.route('**/api/v1/**', route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'benchmark', me } });
            if (path === '/api/v1/feed') return route.fulfill({ json: { posts, next_before: null } });
            if (path === '/api/v1/me/today') return route.fulfill({ json: { date: '2026-11-28', events, meetings: [], deadlines: [], unread: 0, builtin_calendar: true, reminders: [] } });
            if (path === '/api/v1/posts/1') return route.fulfill({ json: posts[0] });
            if (path.includes('/comments')) return route.fulfill({ json: { comments: [], next_before: null } });
            if (path.includes('/avatar')) return route.fulfill({ status: 404, body: '' });
            return route.fulfill({ json: {} });
          });
          const started = performance.now();
          const path = scenario === 'feed' ? '/feed' : '/feed?srunal_start=feed_post_1';
          await page.goto(target.base + path, { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(({ count, detail }) =>
            document.querySelectorAll('article').length === count && (!detail || location.pathname === '/posts/1'),
            { count: scenario === 'feed' ? 20 : 1, detail: scenario === 'postLink' });
          const readyMs = Math.round(performance.now() - started);
          const preReadyBytes = bytes;
          await page.waitForTimeout(250);
          const metrics = await cdp.send('Performance.getMetrics');
          const timing = Object.fromEntries(metrics.metrics.map(item => [item.name, item.value]));
          const phases = await page.evaluate(path => {
            const resources = performance.getEntriesByType('resource');
            const end = route => Math.round(resources.find(item => new URL(item.name).pathname === route)?.responseEnd || 0);
            return { authResponseMs: end('/api/v1/auth/telegram'), dataResponseMs: end(path),
              firstContentfulPaintMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0),
              observerCounts: window.__observerCounts };
          }, scenario === 'feed' ? '/api/v1/feed' : '/api/v1/posts/1');
          samples.get(name).push({ readyMs, bytes, preReadyBytes, requests, ...phases, taskDurationMs: (timing.TaskDuration || 0) * 1000, scriptDurationMs: (timing.ScriptDuration || 0) * 1000, heapUsedBytes: timing.JSHeapUsedSize, feedRequests, todayRequests, zenRequests });
          await context.close();
        }
      }
      for (const [name, runs] of samples) {
        report.versions[name][scenario] = {
          p95OpenMs: percentile(runs.map(run => run.readyMs), .95),
          medianOpenMs: percentile(runs.map(run => run.readyMs), .5),
          meanTransferredBytes: Math.round(runs.reduce((sum, run) => sum + run.bytes, 0) / runs.length),
          meanBytesToReady: Math.round(runs.reduce((sum, run) => sum + run.preReadyBytes, 0) / runs.length),
          meanRequests: runs.reduce((sum, run) => sum + run.requests, 0) / runs.length,
          meanTaskDurationMs: runs.reduce((sum, run) => sum + run.taskDurationMs, 0) / runs.length,
          meanScriptDurationMs: runs.reduce((sum, run) => sum + run.scriptDurationMs, 0) / runs.length,
          meanHeapUsedBytes: Math.round(runs.reduce((sum, run) => sum + run.heapUsedBytes, 0) / runs.length),
          feedRequestsPerRun: [...new Set(runs.map(run => run.feedRequests))],
          todayRequestsPerRun: [...new Set(runs.map(run => run.todayRequests))],
          zenRequestsPerRun: [...new Set(runs.map(run => run.zenRequests))],
          observerCounts: runs.at(-1).observerCounts,
          runs,
        };
        const { runs: samples, ...summary } = report.versions[name][scenario];
        console.log(name, scenario, JSON.stringify({ samples: samples.length, ...summary }));
      }
    }
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    const candidate = report.versions[values['candidate-label']];
    assert.deepEqual(candidate.feed.feedRequestsPerRun, [1]);
    assert.deepEqual(candidate.postLink.feedRequestsPerRun, [0]);
  } finally {
    await browser.close();
    await Promise.all([baseline, current, reference].filter(Boolean).map(({ server }) => new Promise(resolve => server.close(resolve))));
  }
}
main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
