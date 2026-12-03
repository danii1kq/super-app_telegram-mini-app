const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync, existsSync, statSync } = require('node:fs');
const { resolve, sep, extname } = require('node:path');
const { chromium } = require(process.env.SRUNAL_PLAYWRIGHT || 'playwright');
const root = resolve(__dirname, '../dist');
const me = { id: '42', public_name: 'Test', lang: 'ru', theme: 'light', timezone: 'Asia/Almaty', friends_visible: true, role: 'user', pinned_apps: ['zen'], sruzen_access: false, rules: { srunal: 1, art: 1, required_srunal: 1, required_art: 1 } };
const server = createServer((req, res) => { let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; } if (!existsSync(file) || statSync(file).isDirectory()) file = resolve(root, 'index.html'); res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' })[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file)); });
let browser;
const watchdog = setTimeout(() => { console.error('WATCHDOG: SruZen core exceeded 45 seconds'); process.exit(2); }, 45_000);
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(8000);
  const errors = [], requests = [], sent = [], chunks = [];
  let accepted = false, failModel = true, generationEnabled = true;
  let releaseConsent;
  const firstConsentDelay = new Promise(resolve => { releaseConsent = resolve; });
  let memory = { enabled: false, revision: 1 };
  let nextSessionId = 1;
  const sessions = [];
  const messages = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => void dialog.accept());
  page.on('request', request => { if (/ZenChatPage[^/]+\.js$/.test(request.url())) chunks.push(request.url()); });
  await page.addInitScript(() => { window.Telegram = { WebApp: { initData: 'fixture', initDataUnsafe: { user: { id: 42 } }, platform: 'android', version: '9.1', isActive: true, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableVerticalSwipes() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} } } }; });
  await page.route('https://telegram.org/**', route => route.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), method = request.method(), path = new URL(request.url()).pathname; requests.push(path);
    if (path === '/api/v1/auth/telegram') return route.fulfill({ json: { token: 'test', me } });
    if (path === '/api/v1/me') return route.fulfill({ json: me });
    if (path === '/api/v1/feed') return route.fulfill({ json: { posts: [], next_before: null } });
    if (path === '/api/v1/sruzen/consent' && method === 'GET') {
      await firstConsentDelay;
      return route.fulfill({ json: { consent: { accepted, version: accepted ? 3 : 0, required_version: 3, generation_enabled: generationEnabled } } });
    }
    if (path === '/api/v1/sruzen/consent' && method === 'PUT') {
      assert.deepEqual(request.postDataJSON(), { version: 3 });
      accepted = true;
      return route.fulfill({ json: { consent: { accepted, version: 3, required_version: 3, generation_enabled: true } } });
    }
    if (path === '/api/v1/chat/sessions' && method === 'GET') return route.fulfill({ json: { sessions } });
    if (path === '/api/v1/chat/sessions' && method === 'POST') {
      const { title } = request.postDataJSON();
      const at = new Date().toISOString();
      const session = { id: String(nextSessionId++), title, created_at: at, updated_at: at };
      sessions.unshift(session);
      return route.fulfill({ json: { session } });
    }
    if (/^\/api\/v1\/chat\/sessions\/\d+\/messages$/.test(path)) {
      const id = path.split('/').at(-2);
      return route.fulfill({ json: { messages: id === '1' ? messages : [] } });
    }
    if (/^\/api\/v1\/chat\/sessions\/\d+$/.test(path) && method === 'DELETE') {
      sessions.splice(sessions.findIndex(session => session.id === path.split('/').at(-1)), 1);
      return route.fulfill({ json: { ok: true } });
    }
    if (path === '/api/v1/chat/memory' && method === 'GET') return route.fulfill({ json: { memory } });
    if (path === '/api/v1/chat/memory' && method === 'PATCH') {
      const body = request.postDataJSON();
      if (body.action === 'enable') memory = { enabled: true, revision: 2, draft: 'Предпочитает короткие ответы.' };
      if (body.action === 'approve') {
        assert.equal(body.revision, 2);
        memory = { enabled: true, revision: 3, summary: body.summary };
      }
      return route.fulfill({ json: { memory } });
    }
    if (path === '/api/v1/chat/memory' && method === 'DELETE') {
      sessions.length = 0;
      messages.length = 0;
      memory = { enabled: false, revision: 4 };
      return route.fulfill({ json: { ok: true } });
    }
    if (path === '/api/v1/chat' && method === 'POST') {
      if (!me.sruzen_access) return route.fulfill({ status: 403, json: { error: { code: 'zen_access_required', message: 'Closed' } } });
      const body = request.postDataJSON();
      sent.push({ body, key: request.headers()['idempotency-key'] });
      if (failModel) return route.fulfill({ status: 503, json: { error: { code: 'zen_model_unavailable', message: 'unavailable' } } });
      const isCrisis = body.text === 'Проверка карточки помощи';
      const timestamps = { created_at: new Date().toISOString(), expires_at: new Date().toISOString() };
      const userMessage = { id: String(messages.length + 1), role: 'user', text: body.text, ...timestamps };
      const assistantMessage = { id: String(messages.length + 2), role: 'assistant', text: isCrisis ? 'Обратись за живой помощью.' : 'Попробуй один маленький шаг. <b>Это текст.</b>', is_crisis: isCrisis, ...timestamps };
      messages.push(userMessage, assistantMessage);
      return route.fulfill({ json: { user_message: userMessage, message: assistantMessage, isCrisis, generation_enabled: true } });
    }
    if (path.includes('/avatar')) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ json: {} });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  console.log('STEP feed and catalogue do not load SruZen');
  await page.goto(base + '/feed');
  await page.getByRole('link', { name: 'Приложения', exact: true }).waitFor();
  assert.equal(requests.filter(path => /\/(?:sruzen|chat)(?:\/|$)/.test(path)).length, 0);
  assert.equal(requests.filter(path => path === '/api/v1/me').length, 0);
  assert.equal(chunks.length, 0);
  const deniedCatalogue = page.waitForResponse(response => response.url().endsWith('/api/v1/me'));
  await page.getByRole('link', { name: 'Приложения', exact: true }).click();
  await deniedCatalogue;
  await page.getByRole('button', { name: 'Настроить', exact: true }).click();
  assert.equal(await page.getByText('SruZen', { exact: true }).count(), 0);
  assert.equal(await page.getByRole('checkbox', { name: 'SruZen' }).count(), 0);

  console.log('STEP denied direct link has owner cleanup and never loads chat');
  await page.goto(base + '/apps/zen');
  await page.getByText('Доступ к SruZen закрыт', { exact: true }).waitFor();
  assert.equal(requests.filter(path => /\/(?:sruzen|chat)(?:\/|$)/.test(path)).length, 0);
  assert.equal(chunks.length, 0);
  const deleteAfterRevoke = page.waitForResponse(response => response.url().endsWith('/api/v1/chat/memory') && response.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Очистить память и историю' }).click();
  assert.equal((await deleteAfterRevoke).status(), 200);
  await page.getByText('История и память удалены', { exact: true }).waitFor();

  console.log('STEP granted account sees SruZen without another login');
  const logins = requests.filter(path => path === '/api/v1/auth/telegram').length;
  me.sruzen_access = true;
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/v1/me')),
    page.getByRole('button', { name: 'Приложения', exact: true }).click(),
  ]);
  await page.getByText('SruZen', { exact: true }).waitFor();
  assert.equal(await page.getByText('ALPHA', { exact: true }).count(), 1);
  assert.equal(requests.filter(path => path === '/api/v1/auth/telegram').length, logins);
  assert.equal(chunks.length, 0);

  console.log('STEP compact consent has no generic help button');
  await page.getByText('SruZen', { exact: true }).click();
  await page.getByRole('status', { name: 'Загрузка', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Нужна помощь сейчас' }).count(), 0);
  assert.equal(await page.getByText('Перед первым сообщением', { exact: true }).count(), 0);
  releaseConsent();
  await page.getByRole('button', { name: 'Согласен и продолжить' }).waitFor();
  assert.equal(chunks.length, 0);
  assert.equal(await page.getByRole('button', { name: 'Нужна помощь сейчас', exact: true }).count(), 0);
  console.log('STEP offline practice has no API or storage side effects');
  const beforePractice = requests.length;
  await page.getByRole('button', { name: 'Короткая практика', exact: true }).click();
  await page.getByText('Ничего не нужно писать: ответы не сохраняются и не отправляются.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await page.getByRole('button', { name: 'Дальше', exact: true }).click();
  await page.getByRole('button', { name: 'Завершить', exact: true }).click();
  assert.equal(requests.length, beforePractice);

  console.log('STEP consent loads chat once; model failure preserves draft');
  await page.reload();
  await page.getByRole('button', { name: 'Согласен и продолжить' }).waitFor();
  await page.evaluate(() => {
    const key = 'srunal.zen.draft.v1.42';
    window.Telegram.WebApp.DeviceStorage = {
      getItem(name, callback) {
        const draft = { text: 'Сохранённый текст', clientId: crypto.randomUUID(), at: Date.now() };
        setTimeout(() => callback(null, name === key ? JSON.stringify(draft) : null), 80);
        return this;
      },
      setItem() {},
      removeItem(name) { if (name === key) window.legacyDraftRemoved = true; },
    };
  });
  await page.getByRole('button', { name: 'Согласен и продолжить' }).click();
  const historyButton = page.getByRole('button', { name: 'Мои чаты', exact: true });
  const historyDrawer = page.getByRole('dialog', { name: 'Мои чаты', exact: true });
  const openHistory = async () => {
    await historyButton.click();
    await historyDrawer.waitFor();
  };
  await openHistory();
  assert.equal(await page.evaluate(() => window.legacyDraftRemoved), undefined, 'keep the draft while there is no destination chat');
  await historyDrawer.getByRole('button', { name: 'Новый чат', exact: true }).click();
  await page.getByRole('textbox', { name: 'Название чата' }).fill('Первый разговор');
  await page.getByRole('button', { name: 'Создать чат' }).click();
  await page.locator('#zen-message').waitFor();
  await page.waitForFunction(() => document.querySelector('#zen-message')?.value === 'Сохранённый текст' && window.legacyDraftRemoved);
  const firstTitle = page.getByRole('heading', { name: 'Первый разговор', exact: true, level: 1 });
  await firstTitle.waitFor();
  const [launcher, title] = await Promise.all([historyButton.boundingBox(), firstTitle.boundingBox()]);
  assert.ok(launcher.x + launcher.width <= title.x, 'History trigger is to the left of the conversation title');
  assert.equal(chunks.length, 1);
  assert.equal(await page.getByRole('button', { name: 'Проверить DeepSeek' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Нужна помощь сейчас' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Настройки чата' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Короткая практика' }).count(), 0);
  await page.locator('#zen-message').fill('Тревожусь перед разговором');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Повторить', exact: true }) }).waitFor();
  assert.equal(await page.locator('#zen-message').inputValue(), 'Тревожусь перед разговором');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].key);
  failModel = false;
  const retryResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/chat') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  assert.equal((await retryResponse).status(), 200);
  await page.locator('article').filter({ hasText: 'Попробуй один маленький шаг.' }).waitFor();
  assert.equal(await page.locator('article b').count(), 0);
  await page.getByText('Попробуй один маленький шаг. <b>Это текст.</b>', { exact: true }).waitFor();
  assert.equal(sent.length, 2);
  assert.equal(sent[0].key, sent[1].key);
  assert.equal(sent[0].body.session_id, '1');

  console.log('STEP physical left drawer closes on left swipe');
  await openHistory();
  await page.waitForFunction(element => Math.abs(element.getBoundingClientRect().left) < 1, await historyDrawer.elementHandle());
  const drawer = await historyDrawer.boundingBox();
  assert.ok(drawer && drawer.x <= 1 && drawer.width < 390, 'History drawer is anchored to the left edge');
  const touch = await page.context().newCDPSession(page);
  const x = Math.round(drawer.x + drawer.width * .8);
  const y = Math.round(drawer.y + drawer.height * .5);
  for (const end of ['touchEnd', 'touchCancel']) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 30, y }] });
    await page.waitForFunction(node => node.dataset.dragging && node.getBoundingClientRect().left < -12, await historyDrawer.elementHandle());
    await touch.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] });
    await page.waitForFunction(node => node.open && !node.dataset.dragging && Math.abs(node.getBoundingClientRect().left) < 1,
      await historyDrawer.elementHandle());
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 5; step++) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - step * 26, y }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await historyDrawer.waitFor({ state: 'hidden' });
  await touch.detach();
  await firstTitle.waitFor();

  console.log('STEP crisis contacts remain accessible only from crisis response');
  await page.locator('#zen-message').fill('Проверка карточки помощи');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await page.getByRole('link', { name: 'Позвонить 112' }).waitFor();
  await page.getByRole('button', { name: 'Вернуться', exact: true }).click();
  await page.getByRole('button', { name: 'Контакты помощи', exact: true }).click();
  await page.getByRole('link', { name: 'Позвонить 112' }).waitFor();
  await page.getByRole('button', { name: 'Вернуться', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Нужна помощь сейчас' }).count(), 0);

  console.log('STEP sessions and reviewed memory');
  await openHistory();
  await historyDrawer.getByRole('button', { name: 'Новый чат', exact: true }).click();
  await page.getByRole('textbox', { name: 'Название чата' }).fill('Второй разговор');
  await page.getByRole('button', { name: 'Создать чат' }).click();
  await page.getByRole('heading', { name: 'Второй разговор' }).waitFor();
  assert.equal(await page.locator('article').count(), 0);
  await openHistory();
  await historyDrawer.getByRole('button', { name: /Первый разговор/ }).click();
  await page.getByText('Попробуй один маленький шаг. <b>Это текст.</b>', { exact: true }).waitFor();
  await openHistory();
  await historyDrawer.getByRole('button', { name: 'Короткая практика', exact: true }).waitFor();
  await historyDrawer.getByRole('button', { name: 'Настройки чата' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Память обо мне' }).click();
  await page.getByRole('button', { name: 'Включить память' }).click();
  await page.getByRole('textbox', { name: 'Предложение для памяти' }).fill('Предпочитает спокойные ответы.');
  await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
  await page.getByText('Предпочитает спокойные ответы.', { exact: true }).waitFor();
  assert.equal(memory.summary, 'Предпочитает спокойные ответы.');
  await page.getByRole('button', { name: 'Очистить память и историю' }).click();
  await page.locator('article').first().waitFor({ state: 'hidden' });
  assert.equal(sessions.length, 0);
  assert.equal(await page.locator('article').count(), 0);
  await page.setViewportSize({ width: 1000, height: 750 });
  await historyButton.waitFor();
  assert.equal(await page.getByRole('complementary', { name: 'Мои чаты' }).count(), 0);
  await openHistory();
  await historyDrawer.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await historyDrawer.waitFor({ state: 'hidden' });

  console.log('STEP server denial during use closes chat without waiting for refresh');
  await openHistory();
  await historyDrawer.getByRole('button', { name: 'Новый чат', exact: true }).click();
  await page.getByRole('button', { name: 'Создать чат' }).click();
  await page.locator('#zen-message').fill('Вымышленный пример');
  me.sruzen_access = false;
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await page.getByText('Доступ к SruZen закрыт', { exact: true }).waitFor();
  assert.equal(await page.locator('#zen-message').count(), 0);

  console.log('STEP disabled model has a clear status and no outgoing request');
  me.sruzen_access = true;
  generationEnabled = false;
  await page.reload();
  await page.locator('#zen-message').waitFor();
  assert.equal(await page.locator('#zen-message').isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Отправить', exact: true }).isDisabled(), true);
  assert.equal(requests.some(path => path.includes('deepseek-check')), false);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ feed: 'zero SruZen API/chunks', consent: 'external consent before chat', help: 'crisis response only', drawer: 'left; closes by swipe or button', draft: 'preserved on 503; retry reused idempotency key', pageErrors: errors }));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { clearTimeout(watchdog); if (browser) await browser.close(); server.close(); });
