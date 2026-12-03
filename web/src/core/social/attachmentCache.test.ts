import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { clearAttachmentCache, watchAttachment, type AttachmentState } from './attachmentCache.ts';
import { advanceSessionGeneration } from '../../shared/api/client.ts';

afterEach(() => {
  advanceSessionGeneration();
  clearAttachmentCache();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function watcher(path: string, retention: 'public' | 'restricted') {
  let current: AttachmentState | undefined;
  let changed = deferred<AttachmentState>();
  const lease = watchAttachment(path, retention, state => {
    current = state;
    changed.resolve(state);
    changed = deferred<AttachmentState>();
  });
  return {
    ...lease,
    get state() { return current; },
    get next() { return changed.promise; },
  };
}

test('public media shares a download and uses the same URL on return', async t => {
  const methods: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_path: string, init?: RequestInit) => {
    methods.push(init?.method ?? 'GET');
    return init?.method === 'HEAD' ? new Response(null, { status: 204 }) : new Response('image');
  });
  const first = watcher('/attachments/1', 'public');
  const other = watcher('/attachments/1', 'public');
  const loaded = await first.next;
  assert.ok(loaded.url);
  assert.equal(other.state?.url, loaded.url);
  first.release();
  other.release();
  const again = watcher('/attachments/1', 'public');
  assert.equal(again.state?.url, loaded.url);
  await again.next;
  assert.deepEqual(methods, ['GET', 'HEAD']);
  again.release();
});

test('a restricted cache hit stays hidden until HEAD succeeds and denial revokes the URL', async t => {
  const revoked = t.mock.method(URL, 'revokeObjectURL');
  let status = 204;
  t.mock.method(globalThis, 'fetch', async (_path: string, init?: RequestInit) => init?.method === 'HEAD'
    ? new Response(null, { status }) : new Response('image'));
  const path = '/attachments/2';
  const first = watcher(path, 'restricted');
  const loaded = await first.next;
  assert.ok(loaded.url);
  first.release();
  const again = watcher(path, 'restricted');
  assert.equal(again.state?.url, undefined);
  assert.equal((await again.next).url, loaded.url);
  again.release();
  status = 404;
  const denied = watcher(path, 'restricted');
  assert.equal(denied.state?.url, undefined);
  assert.ok((await denied.next).error);
  assert.deepEqual(revoked.mock.calls.map(call => call.arguments[0]), [loaded.url]);
  denied.release();
});

test('logout cancels pending requests and late bytes are discarded', async t => {
  const response = deferred<Response>();
  let signal: AbortSignal | null | undefined;
  t.mock.method(globalThis, 'fetch', (_path: string, init?: RequestInit) => {
    signal = init?.signal;
    return response.promise;
  });
  const photo = watcher('/attachments/3', 'restricted');
  advanceSessionGeneration();
  clearAttachmentCache();
  assert.ok(signal?.aborted);
  response.resolve(new Response('previous account'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(photo.state?.url, undefined);
  photo.release();
});

test('least recently used inactive images are evicted at the count limit', async t => {
  const revoked = t.mock.method(URL, 'revokeObjectURL');
  t.mock.method(globalThis, 'fetch', async () => new Response('image'));
  const visible = watcher('/attachments/4', 'public');
  await visible.next;
  let oldest: string | undefined;
  for (let id = 5; id <= 52; id++) {
    const image = watcher(`/attachments/${id}`, 'public');
    const loaded = await image.next;
    oldest ??= loaded.url;
    image.release();
  }
  assert.deepEqual(revoked.mock.calls.map(call => call.arguments[0]), [oldest]);
  assert.ok(visible.state?.url);
  visible.release();
});
