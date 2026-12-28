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
  const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
  res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
  res.end(readFileSync(file));
});

async function checkReleaseNotifications(browser, base, viewport) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10_000);
  const time = hours => new Date(Date.now() + hours * 3_600_000).toISOString();
  const localTime = hours => {
    const value = new Date(time(hours));
    return new Date(+value - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  };
  const expiry = time(1);
  const meeting = { id: '7', title: 'Coffee fixture', starts_at: time(3), ends_at: time(4), mine: true, attendance: 'going',
    in_calendar: true, going: 1, revision: 1 };
  const vote = { id: '8', author_id: '12', author_name: 'Organizer', text: 'Choose a time fixture', expires_at: expiry,
    created_at: time(0), mine: false, responses: 0, responded: false,
    time_slots: [{ id: '81', starts_at: time(3), ends_at: time(4), votes: 0, voted: false },
      { id: '82', starts_at: time(5), ends_at: time(6), votes: 0, voted: false }] };
  const announcement = { id: '1', title: 'Maintenance fixture', body: 'The app will return shortly.', published_at: time(0) };
  let answered = false, published = 0, feedRequests = 0, pollRequests = 0, moved = 0;
  let polls = {};
  await page.addInitScript(() => {
    localStorage.setItem('srunal.lang', 'en');
    window.Telegram = { WebApp: { initData: 'fixture', platform: 'android', version: '9.1', isActive: true,
      ready() {}, expand() {}, onEvent() {}, offEvent() {}, isVersionAtLeast: () => false } };
  });
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (path === '/auth/telegram') return route.fulfill({ json: { token: 'user', me: {
      id: '42', public_name: 'Fixture', lang: 'en', theme: 'light', timezone: 'Asia/Almaty', role: 'admin',
      rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
    } } });
    if (path === '/me/today') return route.fulfill({ json: { date: '2026-12-06', events: [], deadlines: [], unread: 0, builtin_calendar: true,
      needs_response: answered ? [] : [{ id: vote.id, kind: 'pulse_vote', title: vote.text, deadline: expiry }],
    } });
    if (path === '/pulse/8') return route.fulfill({ json: vote });
    if (path === '/pulse/8/time-votes') {
      assert.deepEqual(route.request().postDataJSON(), { slot_ids: ['81'] });
      answered = true;
      return route.fulfill({ json: { ok: true } });
    }
    if (path === '/pulse-meetings/7') {
      if (method === 'PATCH') {
        const body = route.request().postDataJSON();
        assert.equal(body.revision, 1);
        Object.assign(meeting, body, { revision: 2 });
        moved++;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: meeting });
    }
    if (path === '/announcements/1') return route.fulfill({ json: announcement });
    if (path === '/admin/announcements') {
      published++;
      const payload = route.request().postDataJSON();
      assert.match(payload.request_id, /^[a-f0-9-]{36}$/);
      assert.equal(payload.title, announcement.title);
      assert.equal(payload.body, announcement.body);
      return route.fulfill({ json: announcement, status: 201 });
    }
    if (path === '/feed') {
      feedRequests++;
      const close = new Date(Date.now() + 2_500).toISOString();
      const posts = ['10', '11'].map(id => {
        const poll = { question: 'Deadline fixture ' + id, options: ['First', 'Second'], voter_visibility: 'anonymous',
          multiple: false, results_after_close: true, closes_at: close, server_time: time(0), closed: false,
          version: 1, my_choices: [1], can_see_voters: false };
        polls[id] = poll;
        return { id, author_id: '43', author_name: 'Fixture', audience: 'public', body: '', created_at: time(0),
          likes: 0, comments: 0, liked_by_me: false, views: 0, shares: 0, poll };
      });
      return route.fulfill({ json: { posts, next_before: null } });
    }
    if (path === '/polls/results') {
      pollRequests++;
      const ids = url.searchParams.get('ids').split(',').sort();
      assert.deepEqual(ids, ['10', '11']);
      if (pollRequests === 1) return route.fulfill({ status: 500, json: {} });
      return route.fulfill({ json: Object.fromEntries(ids.map(id => [id, { ...polls[id], server_time: time(0), closed: true, counts: [2, 1] }])) });
    }
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto(base + '/today');
    await page.getByRole('heading', { name: 'Needs my response' }).waitFor();
    await page.getByRole('link', { name: /Choose a time fixture/ }).click();
    await page.waitForURL('**/apps/pulse/status/8');
    await page.getByRole('checkbox').first().click();
    await page.getByRole('button', { name: 'Save selection' }).click();
    await page.getByText('Selection saved', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.waitForURL('**/today');
    await page.getByRole('heading', { name: 'Needs my response' }).waitFor({ state: 'hidden' });

    await page.goto(base + '/apps/pulse/meetings/7');
    await page.getByRole('button', { name: 'Reschedule meeting' }).click();
    const fields = page.locator('input[type="datetime-local"]');
    await fields.first().fill(localTime(7));
    await fields.nth(1).fill(localTime(8));
    await page.getByRole('button', { name: 'Reschedule meeting' }).click();
    await fields.first().waitFor({ state: 'hidden' });
    assert.equal(moved, 1);

    await page.goto(base + '/feed?srunal_start=announcement_1');
    await page.waitForURL('**/profile/news/1');
    await page.getByText(announcement.body, { exact: true }).waitFor();
    assert.equal(feedRequests, 0);
    await page.goto(base + '/admin');
    await page.getByRole('button', { name: 'SruNal news' }).click();
    await page.getByLabel('Title').fill(announcement.title);
    await page.getByLabel('Announcement text').fill(announcement.body);
    await page.getByRole('button', { name: 'Preview' }).click();
    assert.equal(published, 0);
    await page.getByRole('button', { name: 'Publish and send' }).click();
    await page.getByText('Announcement published', { exact: true }).waitFor();
    assert.equal(published, 1);

    await page.goto(base + '/feed');
    // The release notice and retry controls can otherwise push the second poll off-screen.
    // Only visible polls are included in the results request.
    await page.getByRole('heading', { name: 'Deadline fixture 11' }).evaluate(el => el.scrollIntoView({ block: 'center' }));
    for (const id of ['10', '11']) {
      assert(await page.locator('[data-feed-post="' + id + '"] section:has(h3)').evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < innerHeight;
      }));
    }
    await page.getByRole('button', { name: 'Retry', exact: true }).first().click();
    await page.getByRole('button', { name: 'Copy results link' }).first().waitFor();
    assert.equal(pollRequests, 2);
    assert.equal(feedRequests, 1);
  } finally {
    await page.close();
  }
}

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
  const tab = name => page.locator('[data-bottom-navigation]').getByRole('link', { name, exact: true });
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

    await tab('Calendar').click();
    await page.waitForURL('**/calendar');
    gate = new Promise(resolve => { allowPrivate = resolve; });
    const head = page.waitForRequest(request => request.method() === 'HEAD' && request.url().endsWith('/attachments/2'));
    await tab('Feed').click();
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
    await tab('Feed').click();
    await photo('1').waitFor();
    assert.equal(count('1', 'GET'), 1);
    assert.equal(count('2', 'GET'), 1);
    assert.equal(requests.slice(beforeReturn).reduce((sum, row) => sum + row.bytes, 0), 0);
    console.log(JSON.stringify({ returnPhotoGETs: 0, returnPhotoBodyBytes: 0, cachedPhotos: 3, fixturePhotoBytes: image.length }));

    await tab('Calendar').click();
    await page.waitForURL('**/calendar');
    denied = true;
    await tab('Feed').click();
    await card('2').getByText('Photo unavailable', { exact: true }).waitFor();
    assert.equal(await photo('2').count(), 0);
    assert.ok(await page.evaluate(url => window.__revocations.includes(url), privateURL));

    await page.reload();
    await photo('1').waitFor();
    assert.equal(count('1', 'GET'), 2);
    assert.ok(await page.evaluate(url => JSON.parse(sessionStorage.getItem('fixtureRevocations')).includes(url), firstURL));

    await tab('Calendar').click();
    await page.waitForURL('**/calendar');
    expire = true;
    denied = false;
    account = '43';
    await tab('Feed').click();
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await photo('1').waitFor();
    assert.equal(count('1', 'GET'), 3);
  } finally {
    allowPrivate?.();
    await page.close();
  }
}

async function checkTabScroll(browser, base, viewport) {
  const mobile = viewport.width < 768;
  const page = await browser.newPage({ viewport, hasTouch: mobile, reducedMotion: 'reduce', timezoneId: 'UTC' });
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date('2026-12-04T12:00:00Z'));
  await page.addInitScript(() => {
    localStorage.setItem('srunal.lang', 'en');
    window.Telegram = { WebApp: {
      initData: 'fixture', platform: 'android', version: '9.1', isActive: true,
      ready() {}, expand() {}, onEvent() {}, offEvent() {}, isVersionAtLeast: () => false,
    } };
  });
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jaxQAAAAASUVORK5CYII=', 'base64');
  const posts = Array.from({ length: 24 }, (_, index) => ({
    id: String(index + 1), author_id: '42', author_name: 'Fixture', audience: 'public',
    body: `Study post ${index + 1}`, created_at: '2026-12-04T08:00:00Z',
    likes: 0, comments: 0, liked_by_me: false, views: 0, shares: 0, saved: true,
    attachment: index === 16 ? { id: '17', kind: 'image', mime: 'image/png', width: 320, height: 100, size: image.length } : undefined,
  }));
  const events = Array.from({ length: 18 }, (_, index) => ({
    id: String(index + 1), title: `January event ${index + 1}`, starts_at: '2027-01-12T09:00:00Z',
    ends_at: '2027-01-12T10:00:00Z', all_day: false, editable: true, version: 1,
  }));
  const linkedEvent = { ...events[0], id: '99', title: 'Linked event fixture', editable: false };
  const feedRequests = [];
  let imageDownloads = 0;
  let account = '42';
  let removeAnchor = false;
  let releaseCalendar;
  const initialCalendar = new Promise(resolve => { releaseCalendar = resolve; });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === '/api/v1/auth/telegram') return route.fulfill({ json: { token: account, me: {
      id: account, public_name: 'Fixture', lang: 'en', theme: 'light', timezone: 'UTC', role: 'user',
      rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
    } } });
    if (pathname === '/api/v1/feed') {
      if (route.request().headers().authorization !== `Bearer ${account}`) return route.fulfill({ status: 401 });
      const before = searchParams.get('before');
      feedRequests.push([searchParams.get('mode'), searchParams.get('q'), before]);
      return route.fulfill({ json: before ? { posts: posts.slice(12).filter(post => !removeAnchor || post.id !== '17'), next_before: null } :
        { posts: posts.slice(0, 12), next_before: '12' } });
    }
    if (pathname === '/api/v1/posts/17') return route.fulfill({ json: posts[16] });
    if (pathname.endsWith('/comments')) return route.fulfill({ json: { comments: [], next_before: null } });
    if (pathname.endsWith('/avatar')) return route.fulfill({ status: 404 });
    if (pathname === '/api/v1/attachments/17') {
      if (route.request().method() === 'HEAD') return route.fulfill({ status: 204 });
      imageDownloads++;
      return route.fulfill({ body: image, contentType: 'image/png' });
    }
    if (pathname === '/api/v1/apps/day/status') {
      await initialCalendar;
      return route.fulfill({ json: { linked: true, builtin: true, configured: true } });
    }
    if (pathname === '/api/v1/apps/day/events') return route.fulfill({ json: { events } });
    if (pathname === '/api/v1/day/events/99') return route.fulfill({ json: linkedEvent });
    if (pathname === '/api/v1/me/today') return route.fulfill({ json: {
      date: '2026-12-04', events: [linkedEvent], deadlines: [], unread: 0, builtin_calendar: true,
    } });
    return route.fulfill({ json: {} });
  });

  const nav = mobile ? page.locator('[data-bottom-navigation]') : page.getByRole('navigation', { name: 'Apps' });
  const tab = name => nav.getByRole('link', { name, exact: true });
  const cdp = mobile ? await page.context().newCDPSession(page) : undefined;
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  async function swipe(x, y, dx, dy = 0, end = 'touchEnd') {
    await touch('touchStart', [{ x, y }]);
    for (const amount of [.2, .5, .8, 1]) {
      await touch('touchMove', [{ x: x + dx * amount, y: y + dy * amount }]);
    }
    await touch(end, []);
  }
  const feedPage = url => url.pathname === '/feed' && url.searchParams.get('view') === 'saved' && url.searchParams.get('q') === 'study';
  const anchor = '[data-feed-post="17"]';
  const scrollTo = selector => page.locator(selector).evaluate(element => {
    window.scrollBy(0, element.getBoundingClientRect().top - 88);
    return window.scrollY;
  });
  const waitForScroll = (position, selector) => page.waitForFunction(({ position, selector }) =>
    Math.abs(window.scrollY - position) < 4 && (!selector || Math.abs(document.querySelector(selector)?.getBoundingClientRect().top - 88) < 4),
  { position, selector });
  try {
    await page.goto(base + '/feed?q=study&view=saved');
    await page.getByRole('button', { name: 'Load more' }).click();
    const feedOffset = await scrollTo(anchor);
    assert.ok(feedOffset > 1000);
    const photo = page.locator(anchor).locator('img[src^="blob:"]');
    await photo.waitFor();
    const source = await photo.getAttribute('src');

    if (mobile) {
      await swipe(290, 355, -30);
      assert.ok(feedPage(new URL(page.url())));
      await swipe(380, 355, -160);
      assert.ok(feedPage(new URL(page.url())));
      await swipe(290, 355, -160, 0, 'touchCancel');
      assert.ok(feedPage(new URL(page.url())));
      await swipe(100, 355, 160);
      assert.ok(feedPage(new URL(page.url())));
      await swipe(290, 355, -160);
      await page.waitForURL('**/today');
      await page.getByRole('heading', { name: 'Today', exact: true }).waitFor();
      await swipe(290, 285, -120, 135);
      assert.equal(new URL(page.url()).pathname, '/today');
      await swipe(100, 820, 160);
      await page.waitForURL(feedPage);
      await waitForScroll(feedOffset, anchor);
      assert.equal(await photo.getAttribute('src'), source);

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const marker = page.locator('.tab-swipe-marker');
      const position = () => marker.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
      await touch('touchStart', [{ x: 290, y: 355 }]);
      await touch('touchMove', [{ x: 260, y: 355 }]);
      await page.waitForFunction(() => document.querySelector('.tab-swipe-marker')?.style.transition === 'none');
      const inDrag = await position();
      assert.ok(inDrag > 0 && inDrag < 78);
      await touch('touchCancel', []);
      await page.waitForFunction(() => new DOMMatrixReadOnly(getComputedStyle(document.querySelector('.tab-swipe-marker')).transform).m41 === 0);
      assert.ok(feedPage(new URL(page.url())));

      await page.evaluate(() => {
        window.__tabSlides = [];
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (frames, options) {
          if (this.matches('main, .load-body')) window.__tabSlides.push({ frames, duration: options.duration });
          return animate.call(this, frames, options);
        };
      });
      await swipe(290, 355, -160);
      await page.waitForURL('**/today');
      await page.waitForFunction(() => window.__tabSlides.length === 1);
      await tab('Calendar').click();
      await page.waitForURL('**/calendar');
      await tab('Calendar').and(nav.locator('[aria-current="page"]')).waitFor();
      const bar = await nav.boundingBox();
      await swipe(90, bar.y + bar.height / 2, 150);
      await page.waitForURL('**/today');
      await page.waitForFunction(() => window.__tabSlides.length === 2);
      assert.deepEqual(await page.evaluate(() => window.__tabSlides.map(({ frames, duration }) => [frames[0].transform, duration])), [
        ['translateX(12px)', 150], ['translateX(-12px)', 150],
      ]);

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await swipe(90, bar.y + bar.height / 2, 150);
      await page.waitForURL(feedPage);
      await waitForScroll(feedOffset, anchor);
      assert.equal(await page.evaluate(() => window.__tabSlides.length), 2);
      assert.equal(await position(), 0);
    }

    const calendarRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/apps/day/status');
    await tab('Calendar').click();
    await calendarRequest;
    await tab('Feed').click();
    await page.waitForURL(feedPage);
    await waitForScroll(feedOffset, anchor);
    releaseCalendar();

    await tab('Calendar').click();
    await page.waitForURL('**/calendar');
    const nextMonth = page.getByRole('button', { name: 'Next month' });
    if (mobile) {
      await nextMonth.waitFor();
      const month = await page.locator('[data-no-tab-swipe]').boundingBox();
      await swipe(285, month.y + 78, -165);
      assert.equal(new URL(page.url()).pathname, '/calendar');
    } else await nextMonth.click();
    const day = page.getByRole('button', { name: /^(12 January|January 12)$/ });
    await day.click();
    const event = page.getByText('January event 10', { exact: true });
    const calendarOffset = await event.evaluate(element => {
      window.scrollBy(0, element.getBoundingClientRect().top - 120);
      return window.scrollY;
    });
    assert.ok(calendarOffset > 100);

    await tab('Feed').click();
    await page.waitForURL(feedPage);
    await waitForScroll(feedOffset, anchor);
    assert.equal(await photo.getAttribute('src'), source);
    assert.equal(await page.getByRole('searchbox').inputValue(), 'study');
    assert.equal(await page.getByRole('button', { name: 'Saved', exact: true }).getAttribute('aria-pressed'), 'true');

    await page.goBack();
    await page.waitForURL('**/calendar');
    await waitForScroll(calendarOffset);
    assert.equal(await day.getAttribute('aria-pressed'), 'true');
    await page.goForward();
    await page.waitForURL(feedPage);
    await waitForScroll(feedOffset, anchor);

    await page.locator(anchor).locator('a[href="/posts/17"]').press('Enter');
    await page.waitForURL('**/posts/17');
    await page.getByRole('heading', { name: 'Post', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.waitForURL(feedPage);
    await waitForScroll(feedOffset, anchor);
    assert.equal(imageDownloads, 1);
    assert.deepEqual(feedRequests, [['saved', 'study', ''], ['saved', 'study', '12']]);

    await tab('Today').click();
    await page.getByRole('link', { name: /Linked event fixture/ }).click();
    await page.waitForURL('**/calendar?event=99');
    await page.getByText(linkedEvent.title, { exact: true }).waitFor();
    await waitForScroll(0);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.waitForURL('**/today');
    await tab('Calendar').click();
    await page.waitForURL('**/calendar');
    await waitForScroll(calendarOffset);
    assert.equal(await day.getAttribute('aria-pressed'), 'true');

    removeAnchor = true;
    await page.clock.setFixedTime(new Date('2026-12-04T12:01:00Z'));
    await tab('Feed').click();
    await page.waitForURL(feedPage);
    await page.waitForFunction(selector => {
      const neighbor = document.querySelector('[data-feed-post="18"]')?.getBoundingClientRect();
      const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
      return !document.querySelector(selector) && window.scrollY > 1000 && neighbor &&
        neighbor.bottom > headerBottom && neighbor.top < window.innerHeight;
    }, anchor);

    account = '43';
    await page.getByRole('searchbox').fill('another study');
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByText('Study post 1', { exact: true }).waitFor();
    await waitForScroll(0);
    await tab('Calendar').click();
    await page.waitForURL('**/calendar');
    await page.getByRole('button', { name: 'Next month' }).waitFor();
    assert.equal(await day.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    releaseCalendar();
    await page.close();
  }
}

async function checkNewPosts(browser, base, viewport) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  const post = id => ({ id: String(id), author_id: '42', author_name: 'Fixture', body: 'Post ' + id,
    audience: 'public', created_at: '2026-12-04T08:00:00Z', likes: 0, comments: 0 });
  const initial = Array.from({ length: 20 }, (_, i) => post(20 - i));
  let published = false;
  let fail = true;
  let probes = 0;
  await page.addInitScript(() => {
    localStorage.setItem('srunal.lang', 'en');
    window.Telegram = { WebApp: { initData: 'fixture', platform: 'android', isActive: true, ready() {}, expand() {},
      onEvent() {}, offEvent() {}, isVersionAtLeast: () => false } };
  });
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'fixture', me: {
      id: '42', public_name: 'Fixture', lang: 'en', theme: 'light', timezone: 'UTC', role: 'user',
      rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
    } } });
    if (pathname === '/api/v1/feed/new') {
      probes++;
      return route.fulfill({ json: { count: Number(published && searchParams.get('after') === '20') } });
    }
    if (pathname === '/api/v1/feed') {
      if (published && !searchParams.has('through') && fail) return route.fulfill({ status: 503 });
      const posts = published && !searchParams.has('through') ? [post(21), ...initial] : initial;
      return route.fulfill({ json: { posts, next_before: null } });
    }
    if (pathname.endsWith('/avatar')) return route.fulfill({ status: 404 });
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto(base + '/feed');
    await page.locator('[data-feed-post="20"]').waitFor();
    assert.equal(probes, 0);
    await page.evaluate(() => window.scrollTo(0, 850));
    const top = await page.evaluate(() => window.scrollY);
    published = true;
    await page.evaluate(() => window.dispatchEvent(new Event('srunal:refresh-feed')));
    await page.getByRole('button', { name: /Show new posts/ }).waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), top);
    await page.getByRole('button', { name: /Show new posts/ }).click();
    await page.getByRole('button', { name: 'Retry loading new posts' }).waitFor();
    assert.equal(await page.locator('[data-feed-post="20"]').count(), 1);
    fail = false;
    await page.getByRole('button', { name: 'Retry loading new posts' }).click();
    await page.locator('[data-feed-post="21"]').waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), 0);
  } finally {
    await page.close();
  }
}

async function checkWatchedDiscussion(browser, base, viewport) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  const post = { id: '1', author_id: '42', author_name: 'Author', body: 'Follow this topic', audience: 'public',
    created_at: '2026-12-04T08:00:00Z', likes: 0, comments: 2 };
  const comment = id => ({ id, post_id: '1', author_id: '90', author_name: 'Author', body: 'New reply ' + id, created_at: post.created_at });
  let watching = false;
  let lastRead = 0;
  let pinned = '';
  await page.addInitScript(() => {
    localStorage.setItem('srunal.lang', 'en');
    window.Telegram = { WebApp: { initData: 'fixture', platform: 'android', isActive: true, ready() {}, expand() {},
      onEvent() {}, offEvent() {}, isVersionAtLeast: () => false } };
  });
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'fixture', me: {
      id: '42', public_name: 'Fixture', lang: 'en', theme: 'light', timezone: 'UTC', role: 'user',
      rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
    } } });
    if (pathname === '/api/v1/posts/1') return route.fulfill({ json: { ...post, watching } });
    if (pathname === '/api/v1/posts/1/watch') {
      const method = route.request().method();
      assert.notEqual(method, 'GET');
      watching = method === 'PUT';
      return route.fulfill({ json: { watching } });
    }
    if (pathname === '/api/v1/posts/1/watch/read') {
      lastRead = Number(route.request().postDataJSON().comment_id);
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/v1/posts/1/pinned-comment') {
      pinned = route.request().method() === 'DELETE' ? '' : route.request().postDataJSON().comment_id;
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/v1/me/discussions') return route.fulfill({ json: { items: watching ? [
      { post_id: '1', author: 'Author', excerpt: post.body, first_unread_id: String(lastRead === 0 ? 11 : 12) },
    ] : [], next_before: null } });
    if (pathname === '/api/v1/posts/1/comments') return route.fulfill({ json: {
      items: searchParams.has('comment_id') ? [comment(searchParams.get('comment_id'))] : [comment('12'), comment('11')],
      pinned_comment: pinned && !searchParams.has('comment_id') ? { id: pinned, author_name: 'Author', body: 'New reply ' + pinned } : undefined,
    } });
    if (pathname === '/api/v1/me/activity') return route.fulfill({ json: { items: [] } });
    if (pathname.endsWith('/avatar')) return route.fulfill({ status: 404 });
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto(base + '/posts/1');
    await page.locator('#discussion-comment-11').getByRole('button', { name: 'Pin comment', exact: true }).click();
    const pin = page.getByRole('complementary', { name: 'Pinned comment' });
    await pin.getByText('New reply 11').waitFor();
    await page.locator('#discussion-comment-12').getByRole('button', { name: 'Pin comment', exact: true }).click();
    await pin.getByText('New reply 12').waitFor();
    await pin.getByRole('link', { name: 'Go to comment' }).click();
    await page.locator('#discussion-comment-12[data-highlight=true]').waitFor();
    assert.equal(lastRead, 0);
    await pin.getByRole('button', { name: 'Unpin comment' }).click();
    await pin.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Follow discussion', exact: true }).click();
    await page.getByRole('button', { name: 'Unfollow discussion', exact: true }).waitFor();
    await page.goto(base + '/profile/activity');
    await page.getByRole('button', { name: 'Discussions', exact: true }).click();
    const read = page.waitForResponse(response => response.url().endsWith('/watch/read') && response.status() === 204);
    await page.getByRole('button', { name: /Follow this topic/ }).click();
    await page.waitForURL('**/posts/1?comment=11');
    await page.locator('#discussion-comment-11[data-highlight=true]').waitFor();
    await read;
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: /Follow this topic/ }).click();
    await page.waitForURL('**/posts/1?comment=12');
    await page.getByRole('button', { name: 'Unfollow discussion', exact: true }).click();
    await page.getByRole('button', { name: 'Follow discussion', exact: true }).waitFor();
  } finally {
    await page.close();
  }
}

async function checkPoll(browser, base, viewport) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('srunal.lang', 'en');
    window.Telegram = { WebApp: { initData: 'fixture', platform: 'android', isActive: true, ready() {}, expand() {},
      onEvent() {}, offEvent() {}, isVersionAtLeast: () => false } };
  });
  const post = { id: '1', author_id: '42', author_name: 'Fixture', body: 'Choose a time', audience: 'public',
    created_at: '2026-12-04T08:00:00Z', likes: 0, comments: 0 };
  let poll;
  let votes = 0;
  let nameFetches = 0;
  let repeatedKey;
  let publishRequests = 0;
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'fixture', me: {
      id: '42', public_name: 'Fixture', lang: 'en', theme: 'light', timezone: 'UTC', role: 'user',
      rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
    } } });
    if (path === '/api/v1/posts' && route.request().method() === 'POST') {
      const req = route.request();
      assert.match(req.headers()['content-type'], /multipart\/form-data/);
      const fields = req.postData();
      assert.match(fields, /name="poll"/);
      assert.match(fields, /name="image"; filename="fixture.gif"/);
      assert.match(fields, /"multiple":true/);
      assert.match(fields, /"voter_visibility":"author"/);
      assert.match(fields, /"question":"Which days\?"/);
      const key = req.headers()['idempotency-key'];
      assert.ok(key);
      if (++publishRequests === 1) {
        repeatedKey = key;
        return route.fulfill({ status: 503 });
      }
      assert.equal(key, repeatedKey);
      poll = { question: 'Which days?', options: ['Friday', 'Monday'], multiple: true, voter_visibility: 'author',
        closes_at: null, closed: false, my_choices: [], version: 0, can_see_voters: false };
      return route.fulfill({ json: { ...post, poll }, status: 201 });
    }
    if (path === '/api/v1/feed') return route.fulfill({ json: { posts: [{ ...post, poll }], next_before: null } });
    if (path === '/api/v1/posts/1') return route.fulfill({ json: { ...post, poll } });
    if (path === '/api/v1/posts/1/poll/vote') {
      assert.deepEqual(route.request().postDataJSON(), { choices: [1, 2], version: 0 });
      votes++;
      poll = { ...poll, my_choices: [1, 2], version: 1, can_see_voters: true, counts: [1, 1] };
      return route.fulfill({ json: poll });
    }
    if (path === '/api/v1/posts/1/poll/voters') {
      nameFetches++;
      return route.fulfill({ json: { items: [{ id: '42', name: 'Visible voter' }], next_after: null } });
    }
    if (path.endsWith('/comments')) return route.fulfill({ json: { items: [] } });
    if (path.endsWith('/avatar')) return route.fulfill({ status: 404 });
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto(base + '/feed/new');
    await page.getByRole('button', { name: 'Add poll', exact: true }).click();
    await page.getByLabel('Question', { exact: true }).fill('Which days?');
    await page.getByLabel('Option 1', { exact: true }).fill('Friday');
    await page.getByLabel('Option 2', { exact: true }).fill('Monday');
    await page.getByLabel('Allow multiple answers').check();
    await page.getByLabel('Who can see names').selectOption('author');
    await page.locator('input[type="file"]').setInputFiles({ name: 'fixture.gif', mimeType: 'image/gif',
      buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64') });
    const publish = page.getByRole('button', { name: 'Publish', exact: true });
    const firstPublish = page.waitForResponse(response => response.url().endsWith('/posts') && response.status() === 503);
    await publish.click();
    await firstPublish;
    await page.locator('nav a[href="/feed"]:visible').click();
    await page.waitForURL('**/feed');
    await page.getByRole('button', { name: 'Create a post' }).click();
    await page.waitForURL('**/feed/new');
    assert.equal(await page.getByLabel('Question', { exact: true }).inputValue(), 'Which days?');
    assert.equal(await page.getByLabel('Who can see names').inputValue(), 'author');
    await page.locator('main img[src^="blob:"]').waitFor();
    await publish.click();
    await page.waitForURL('**/posts/1');
    await page.locator('nav a[href="/feed"]:visible').click();
    await page.getByRole('heading', { name: 'Which days?' }).waitFor();
    assert.equal(votes + nameFetches, 0);
    assert.equal(await page.getByRole('button', { name: /Voters/ }).count(), 0);
    await page.getByRole('checkbox', { name: 'Friday' }).check();
    await page.getByRole('checkbox', { name: 'Monday' }).check();
    await page.getByRole('button', { name: 'Vote', exact: true }).click();
    const voters = page.getByRole('button', { name: 'Voters · Friday' });
    await voters.waitFor();
    assert.equal(nameFetches, 0);
    assert.equal(await page.getByRole('checkbox', { name: /Friday/ }).isDisabled(), true);
    await voters.click();
    await page.getByRole('link', { name: 'Visible voter' }).waitFor();
    assert.equal(nameFetches, 1);
    assert.equal(votes, 1);
    await page.getByRole('button', { name: 'Create a post' }).click();
    await page.getByRole('button', { name: 'Add poll', exact: true }).click();
    await page.getByLabel('Question', { exact: true }).fill('Past deadline');
    await page.getByLabel('Option 1', { exact: true }).fill('First');
    await page.getByLabel('Option 2', { exact: true }).fill('Second');
    await page.getByLabel('Closes at').fill('2020-01-01T10:00');
    assert.equal(await publish.isDisabled(), true);
    await page.getByRole('button', { name: 'Clear draft' }).click();
    await page.getByRole('button', { name: 'Add poll', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function checkWinter(browser, base, width, lang, theme) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, timezoneId: 'Asia/Almaty',
    reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const capture = async name => {
    if (!screenshots) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(screenshots, name + '-' + lang + '-' + width + '.png') });
  };
  const title = { ru: 'Новогоднее оформление', kk: 'Жаңа жылдық безендіру', en: 'New Year theme' }[lang];
  const greeting = { ru: 'С Новым годом!', kk: 'Жаңа жыл құтты болсын!', en: 'Happy New Year!' }[lang];
  await page.clock.setFixedTime(new Date('2026-12-28T09:35:00Z'));
  await page.addInitScript(({ lang, theme }) => {
    localStorage.setItem('srunal.lang', lang);
    localStorage.setItem('srunal.theme', theme);
    window.Telegram = { WebApp: { initData: 'fixture', version: '9.1', isActive: true, platform: 'android',
      isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {},
      BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} } } };
  }, { lang, theme });
  await page.route('https://telegram.org/**', r => r.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', r => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/v1/auth/telegram') return r.fulfill({ json: { token: 'test', me: {
      id: '42', public_name: 'Daniil', lang, theme, timezone: 'Asia/Almaty', role: 'user',
      rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 },
    } } });
    if (path === '/api/v1/me/today') return r.fulfill({ json: { events: [], deadlines: [], unread: 0, builtin_calendar: true } });
    if (path === '/api/v1/feed') return r.fulfill({ json: { posts: [], next_before: null } });
    if (path.endsWith('/avatar')) return r.fulfill({ status: 404 });
    return r.fulfill({ json: {} });
  });
  try {
    await page.goto(base + '/today');
    const clock = page.getByRole('timer');
    await clock.waitFor();
    const digits = clock.locator('strong');
    assert.deepEqual(await digits.allTextContents(), ['03', '09', '25', '00']);
    await page.clock.setFixedTime(new Date('2026-12-28T09:35:01Z'));
    await clock.getByText('59', { exact: true }).waitFor();
    assert.deepEqual(await digits.allTextContents(), ['03', '09', '24', '59']);
    if (theme === 'dark') assert.equal(await page.locator('.new-year').evaluate(el => getComputedStyle(el, '::after').animationName), 'none');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture('winter');
    await page.clock.setFixedTime(new Date('2026-12-31T18:59:59Z'));
    await clock.getByText('01', { exact: true }).waitFor();
    assert.deepEqual(await digits.allTextContents(), ['00', '00', '00', '01']);
    await page.clock.setFixedTime(new Date('2026-12-31T19:00:00Z'));
    await page.getByText(greeting).waitFor();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('time[datetime="2027-01-01"]').waitFor();
    await capture('midnight');
    await page.locator('nav a[href="/profile"]').click();
    const toggle = page.getByRole('switch', { name: title });
    await toggle.waitFor();
    await capture('settings');
    await toggle.click();
    assert.equal(await page.locator('[data-winter]').count(), 0);
    await page.reload();
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
    await toggle.click();
    await page.locator('nav a[href="/feed"]').click();
    await page.locator('[data-winter="feed"] input[type=search]').waitFor();
    const notice = page.locator('aside a[href="/changelog"]');
    await notice.waitFor();
    await capture('feed');
    await page.locator('aside button').click();
    await page.reload();
    await page.locator('[data-winter="feed"] input[type=search]').waitFor();
    assert.equal(await notice.count(), 0);
    await page.clock.setFixedTime(new Date('2027-01-10T19:00:00Z'));
    await page.evaluate(() => {
      window.Telegram.WebApp.isActive = false;
      document.dispatchEvent(new Event('visibilitychange'));
      window.Telegram.WebApp.isActive = true;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('[data-winter]').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    for (const [width, lang, theme] of [[390, 'ru', 'light'], [320, 'kk', 'dark'], [1280, 'en', 'dark']]) {
      await checkWinter(browser, base, width, lang, theme);
    }
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await checkNewPosts(browser, base, viewport);
      await checkWatchedDiscussion(browser, base, viewport);
      await checkPoll(browser, base, viewport);
    }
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
    await checkTabScroll(browser, base, { width: 390, height: 844 });
    await checkTabScroll(browser, base, { width: 1280, height: 800 });
    await checkReleaseNotifications(browser, base, { width: 390, height: 844 });
    await checkReleaseNotifications(browser, base, { width: 1280, height: 800 });
  } finally {
    await browser.close();
  }
}

main().then(() => console.log('Startup, photos, tab navigation, meeting responses, poll results and announcements: passed'))
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => server.close());
