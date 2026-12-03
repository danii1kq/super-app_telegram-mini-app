const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');

function browser() {
  const listeners = new Map();
  const on = (type, callback) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(callback);
  };
  const off = (type, callback) => listeners.get(type)?.delete(callback);
  const emit = type => { for (const callback of listeners.get(type) ?? []) callback(); };
  let nextTimer = 1;
  let now = 0;
  const timers = new Map();
  const window = {
    innerHeight: 800,
    addEventListener: on,
    removeEventListener: off,
    setTimeout(callback, delay) {
      const id = nextTimer++;
      timers.set(id, { callback, at: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
  };
  const header = { height: 72, getBoundingClientRect: () => ({ bottom: header.height, height: header.height }) };
  const nav = { height: 64, getBoundingClientRect: () => ({ bottom: nav.height, height: nav.height }) };
  const document = {
    hidden: false,
    addEventListener: on,
    removeEventListener: off,
    querySelector(selector) { return selector === 'header' ? header : selector === '[data-bottom-navigation]' ? nav : null; },
    querySelectorAll(selector) { return selector === 'header, [data-bottom-navigation]' ? [header, nav] : []; },
  };
  class IntersectionObserver {
    static instances = [];
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      this.observations = [];
      this.disconnected = false;
      IntersectionObserver.instances.push(this);
    }
    observe(target) { this.observations.push(target); this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); this.disconnected = true; }
    emit(target, isIntersecting, intersectionRatio) {
      if (this.targets.has(target)) this.callback([{ target, isIntersecting, intersectionRatio }], this);
    }
  }
  class ResizeObserver {
    static instances = [];
    constructor(callback) {
      this.callback = callback;
      this.targets = new Set();
      ResizeObserver.instances.push(this);
    }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); }
    emit(target) { this.callback([{ target }], this); }
  }
  const source = readFileSync(new URL('../src/core/social/feedObservers.ts', pathToFileURL(__filename)), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.equal(compiled.diagnostics.length, 0);
  const module = { exports: {} };
  new Function('exports', 'module', 'window', 'document', 'IntersectionObserver', 'ResizeObserver', compiled.outputText)(
    module.exports, module, window, document, IntersectionObserver, ResizeObserver,
  );
  return {
    api: module.exports, window, document, header, nav, IntersectionObserver, ResizeObserver, emit,
    target(height = 400) { return { height, getBoundingClientRect() { return { bottom: this.height, height: this.height }; } }; },
    tick(milliseconds) {
      now += milliseconds;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.callback();
        }
      }
    },
    get timerCount() { return timers.size; },
  };
}

test('feed cards pool intersection and resize observers and release them', () => {
  const env = browser();
  const { observeFeedIntersection, observeFeedResize } = env.api;
  const first = env.target();
  const second = env.target();
  const otherGeometry = env.target(900);
  const seen = [];
  const stopFirst = observeFeedIntersection(first, () => seen.push('first'), { rootMargin: '160px 0px' });
  const stopSecond = observeFeedIntersection(second, () => seen.push('second'), { rootMargin: '160px 0px' });
  assert.deepEqual(env.IntersectionObserver.instances.at(-1).observations, [first, second]);
  const stopOther = observeFeedIntersection(otherGeometry, () => seen.push('other'), { rootMargin: '160px 0px', threshold: 0.25 });
  assert.equal(env.IntersectionObserver.instances.filter(observer => !observer.disconnected).length, 1);
  const shared = env.IntersectionObserver.instances.at(-1);
  assert.deepEqual(shared.options, { rootMargin: '160px 0px', threshold: [0, 0.25] });
  shared.emit(first, true, 1);
  shared.emit(second, true, 1);
  assert.deepEqual(seen, ['first', 'second']);

  const stopFirstResize = observeFeedResize(first, () => seen.push('resize-first'));
  const stopSecondResize = observeFeedResize(second, () => seen.push('resize-second'));
  assert.equal(env.ResizeObserver.instances.length, 1);
  const resize = env.ResizeObserver.instances[0];
  resize.emit(first);
  resize.emit(second);
  assert.deepEqual(seen.slice(-2), ['resize-first', 'resize-second']);

  stopFirst();
  assert.equal(shared.targets.has(first), false);
  assert.equal(shared.targets.has(second), true);
  stopSecond();
  stopOther();
  stopFirstResize();
  stopSecondResize();
  assert.equal(shared.targets.size, 0);
  assert.equal(resize.targets.size, 0);
});

test('post view keeps fixed margins, tall-card threshold and one stable second', () => {
  const env = browser();
  const target = env.target(2000);
  const records = [];
  const stop = env.api.observePostView(target, onError => records.push(onError));
  try {
    assert.equal(env.IntersectionObserver.instances.filter(observer => !observer.disconnected).length, 1);
    assert.equal(env.ResizeObserver.instances.length, 1);
    const observer = env.IntersectionObserver.instances.at(-1);
    const threshold = (800 - 72 - 64) / 2000 / 2;
    assert.deepEqual(observer.options, { rootMargin: '-72px 0px -64px 0px', threshold: [0, threshold] });
    assert.equal(env.ResizeObserver.instances[0].targets.size, 3, 'card, header and nav share one resize observer');

    observer.emit(target, true, threshold - 0.001);
    env.tick(1000);
    assert.equal(records.length, 0);
    observer.emit(target, true, threshold);
    env.tick(999);
    assert.equal(records.length, 0);
    env.tick(1);
    assert.equal(records.length, 1);
    observer.emit(target, true, 1);
    env.tick(1000);
    assert.equal(records.length, 1, 'success allows only one attempt');

    records.shift()();
    observer.emit(target, true, threshold);
    env.tick(1000);
    assert.equal(records.length, 1, 'an error permits another attempt');
  } finally { stop(); }
});

test('post view restarts after exit, hidden document and geometry changes', () => {
  const env = browser();
  const target = env.target(400);
  const records = [];
  const stop = env.api.observePostView(target, onError => records.push(onError));
  try {
    const observer = env.IntersectionObserver.instances.at(-1);
    assert.equal(observer.options.threshold[1], 0.5);
    observer.emit(target, true, 0.5);
    env.tick(500);
    observer.emit(target, false, 0);
    env.tick(1000);
    assert.equal(records.length, 0);

    observer.emit(target, true, 0.5);
    env.document.hidden = true;
    env.emit('visibilitychange');
    env.tick(1000);
    assert.equal(records.length, 0, 'hidden document cancels the stable second');
    env.document.hidden = false;
    env.emit('visibilitychange');
    env.IntersectionObserver.instances.at(-1).emit(target, true, 0.5);
    env.tick(1000);
    assert.equal(records.length, 1);

    records.shift()();
    env.header.height = 100;
    target.height = 1000;
    env.ResizeObserver.instances[0].emit(target);
    const resized = env.IntersectionObserver.instances.at(-1);
    assert.equal(env.IntersectionObserver.instances.filter(observer => !observer.disconnected).length, 1, 'new geometry reuses the pool with a new key');
    assert.deepEqual(resized.options, {
      rootMargin: '-100px 0px -64px 0px',
      threshold: [0, (800 - 100 - 64) / 1000 / 2],
    });
    resized.emit(target, true, 1);
    env.tick(1000);
    assert.equal(records.length, 1);
  } finally { stop(); }
});

test('two post cards share both native observers without sharing attempts', () => {
  const env = browser();
  const first = env.target();
  const second = env.target();
  const records = [];
  const stopFirst = env.api.observePostView(first, () => records.push('first'));
  const stopSecond = env.api.observePostView(second, () => records.push('second'));
  try {
    assert.equal(env.IntersectionObserver.instances.filter(observer => !observer.disconnected).length, 1);
    assert.equal(env.ResizeObserver.instances.length, 1);
    const observer = env.IntersectionObserver.instances.at(-1);
    assert.equal(observer.targets.has(first), true);
    assert.equal(observer.targets.has(second), true);
    observer.emit(first, true, 0.5);
    observer.emit(second, true, 0.5);
    env.tick(500);
    observer.callback([
      { target: first, isIntersecting: true, intersectionRatio: 1 },
      { target: second, isIntersecting: true, intersectionRatio: 1 },
    ], observer);
    env.tick(500);
    assert.deepEqual(records.sort(), ['first', 'second']);
  } finally {
    stopFirst();
    stopSecond();
  }
});

test('a desktop rail leaves the vertical viewing area available', () => {
  const env = browser();
  env.document.querySelector = selector => selector === 'header' ? env.header : null;
  assert.deepEqual(env.api.postViewOptions(env.target(2000)), {
    rootMargin: '-72px 0px -0px 0px', threshold: (800 - 72) / 4000,
  });
});
