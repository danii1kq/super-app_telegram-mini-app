import assert from 'node:assert/strict';
import test from 'node:test';

Object.assign(globalThis, { window: globalThis });

test('Docgen restores callback-based DeviceStorage into the local fast path', async () => {
  const local = new Map<string, string>();
  const remote = new Map<string, string>([
    ['srunal.mini.draft', '{"topics":"Restored"}'],
    ['srunal.mini.lang', 'kk'],
    ['srunal.mini.theme', 'light'],
  ]);
  const previousTelegram = window.Telegram;
  const previousStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => { local.set(key, value); },
    removeItem: (key: string) => { local.delete(key); },
  } });
  window.Telegram = { WebApp: {
    initData: 'fixture', initDataUnsafe: {}, platform: 'android', version: '9.0',
    isVersionAtLeast: () => true,
    DeviceStorage: {
      getItem: (key: string, callback: (error: string | null, value?: string) => void) => {
        setTimeout(() => callback(null, remote.get(key)), 5);
      },
      setItem: () => {}, removeItem: () => {}, clear: () => {},
    },
  } as unknown as TelegramWebApp };
  try {
    local.set('srunal.mini.theme', 'dark');
    const { deviceStorage } = await import('./sdk.ts');
    await deviceStorage.restore();
    assert.equal(deviceStorage.get('srunal.mini.draft'), '{"topics":"Restored"}');
    assert.equal(deviceStorage.get('srunal.mini.lang'), 'kk');
    assert.equal(deviceStorage.get('srunal.mini.theme'), 'dark');
  } finally {
    window.Telegram = previousTelegram;
    if (previousStorage) Object.defineProperty(window, 'localStorage', previousStorage);
  }
});
