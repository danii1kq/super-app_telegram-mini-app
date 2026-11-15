import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindBackButton, installPreloadRecovery, onAppActivityChange } from './miniapp.ts';

test('Telegram minimization pauses activity even while the document stays visible', () => {
  const names = ['window', 'document'] as const;
  const previous = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const handlers = new Map<string, () => void>();
  const tg = { isActive: true, onEvent: (name: string, fn: () => void) => handlers.set(name, fn), offEvent: (name: string) => handlers.delete(name) };
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { Telegram: { WebApp: tg } } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  try {
    const states: boolean[] = [];
    const stop = onAppActivityChange(active => states.push(active));
    tg.isActive = false;
    handlers.get('deactivated')!();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    tg.isActive = true;
    handlers.get('activated')!();
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(states, [true, false, true]);
    stop();
    assert.equal(handlers.size, 0);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(states.length, 3);
  } finally {
    names.forEach((name, i) => {
      if (previous[i]) Object.defineProperty(globalThis, name, previous[i]!);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});

test('native Back closes only the top dialog, then returns control to the screen', () => {
  const listeners = new Set<() => void>();
  const actions: string[] = [];
  let visible = false;
  const button = {
    show: () => { visible = true; }, hide: () => { visible = false; },
    onClick: (callback: () => void) => { listeners.add(callback); },
    offClick: (callback: () => void) => { listeners.delete(callback); },
  };
  const click = () => listeners.forEach(callback => callback());
  const stopScreen = bindBackButton(button, () => actions.push('screen'));
  const stopDialog = bindBackButton(button, () => actions.push('dialog'));
  assert.equal(listeners.size, 1);
  click();
  assert.deepEqual(actions, ['dialog']);
  stopDialog();
  assert.equal(visible, true);
  click();
  assert.deepEqual(actions, ['dialog', 'screen']);
  stopScreen();
  stopScreen();
  assert.equal(visible, false);
  assert.equal(listeners.size, 0);
  const stopAgain = bindBackButton(button, () => actions.push('remount'));
  click();
  stopAgain();
  assert.equal(actions.at(-1), 'remount');
  assert.equal(listeners.size, 0);
});

test('a missing lazy module reloads once, and offline or repeated failures do not loop', () => {
  const globals = ['window', 'navigator', 'sessionStorage'] as const;
  const previous = globals.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const values = new Map<string, string>();
  let reloads = 0;
  const target = Object.assign(new EventTarget(), { location: { reload: () => { reloads++; } } });
  const network = { onLine: true };
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
  for (const [name, value] of [['window', target], ['navigator', network], ['sessionStorage', storage]] as const) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  try {
    const stop = installPreloadRecovery();
    const first = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(first);
    assert.equal(reloads, 1);
    assert.equal(first.defaultPrevented, true);
    const repeated = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(repeated);
    assert.equal(reloads, 1);
    assert.equal(repeated.defaultPrevented, false);
    values.clear();
    network.onLine = false;
    target.dispatchEvent(new Event('vite:preloadError'));
    assert.equal(reloads, 1);
    network.onLine = true;
    stop();
    target.dispatchEvent(new Event('vite:preloadError'));
    assert.equal(reloads, 1);
  } finally {
    globals.forEach((name, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});
