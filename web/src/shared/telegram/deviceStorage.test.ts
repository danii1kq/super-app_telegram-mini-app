import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeviceStorage } from './deviceStorage.ts';

function fixture() {
  const values = new Map<string, string>();
  const reads: ((error: string | null, value?: string | null) => void)[] = [];
  const store = createDeviceStorage(() => ({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  }), () => ({
    getItem(_key, callback) { reads.push(callback); return this; },
    setItem() {}, removeItem() {},
  }));
  return { values, reads, store };
}

test('DeviceStorage restores the callback value once, ignoring the SDK return value', async () => {
  const { reads, store } = fixture();
  const first = store.restore('draft');
  assert.ok(first);
  assert.equal(first, store.restore('draft'));
  assert.equal(store.get('draft'), null);
  reads[0]!(null, 'existing text');
  await first;
  assert.equal(store.get('draft'), 'existing text');
  assert.equal(store.restore('draft'), undefined);
  assert.equal(reads.length, 1);
});

test('a late native read cannot undo an edit or deletion', async () => {
  const { reads, store, values } = fixture();
  const edit = store.restore('edit');
  const remove = store.restore('remove');
  const other = store.restore('other');
  store.set('edit', 'typed now');
  store.remove('remove');
  values.set('other', 'from another tab');
  for (const finish of reads) finish(null, 'obsolete');
  await Promise.all([edit, remove, other]);
  assert.equal(store.get('edit'), 'typed now');
  assert.equal(store.get('remove'), null);
  assert.equal(store.get('other'), 'from another tab');
});

test('changing accounts invalidates native reads even on returning to the same key', async () => {
  const { reads, store } = fixture();
  const previous = store.restore('account.42');
  const language = store.restore('lang', false);
  store.cancelAccountReads();
  const current = store.restore('account.42');
  reads[0]!(null, 'old session');
  assert.equal(store.get('account.42'), null);
  reads[1]!(null, 'kk');
  reads[2]!(null, 'current session');
  await Promise.all([previous, language, current]);
  assert.equal(store.get('lang'), 'kk');
  assert.equal(store.get('account.42'), 'current session');
});

test('a missing native key resolves without further reads during render', async () => {
  const { reads, store } = fixture();
  const read = store.restore('missing');
  reads[0]!(null, null);
  await read;
  assert.equal(store.get('missing'), null);
  assert.equal(store.restore('missing'), undefined);
  assert.equal(reads.length, 1);
});
