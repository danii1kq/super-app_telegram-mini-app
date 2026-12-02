import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceSessionGeneration, api, apiBlob, apiUpload, ApiError, clearSessionToken,
  retryDelay, retryQueryOnce, setSessionToken, setUnauthorizedHandler, StaleSessionError,
} from './client.ts';

test('a busy server is retried after the seconds it asks for', () => {
  assert.equal(retryDelay('5'), 5000);
  assert.equal(retryDelay('1'), 1000);
});

test('a missing or broken Retry-After is not retried', () => {
  assert.equal(retryDelay(null), undefined);
  assert.equal(retryDelay(''), undefined);
  assert.equal(retryDelay('soon'), undefined);
  assert.equal(retryDelay('-3'), undefined);
});

test('a zero Retry-After means retry right away', () => {
  assert.equal(retryDelay('0'), 0);
});

test('long waits and HTTP-dates preserve the server deadline', () => {
  assert.equal(retryDelay('600'), 600000);
  assert.equal(retryDelay('Thu, 01 Jan 1970 00:01:30 GMT', 30_000), 60_000);
  assert.equal(retryDelay('Thu, 01 Jan 1970 00:00:00 GMT', 30_000), 0);
});

test('a long login cooldown survives manual retries and a new login generation', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  const now = Date.now;
  let clock = now();
  Date.now = () => clock;
  globalThis.fetch = async () => {
    if (++calls > 1) return Response.json({ ok: true });
    return Response.json({ error: { code: 'login_rate_limited' } }, { status: 429, headers: { 'Retry-After': '60' } });
  };
  try {
    const login = () => api('/auth/telegram', { method: 'POST' });
    const check = (error: unknown) => error instanceof ApiError && error.retryAt === clock + 60_000 &&
      error.status === 429 && !retryQueryOnce(0, error) && error.message.includes('Повторите');
    await assert.rejects(login, check);
    advanceSessionGeneration();
    await assert.rejects(login, check);
    assert.equal(calls, 1);
    clock += 60_000;
    assert.deepEqual(await login(), { ok: true });
  } finally {
    Date.now = now;
    globalThis.fetch = original;
  }
});

test('HTML and empty proxy errors retain the HTTP status; 503 writes are not replayed', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1 ? new Response('<html>gateway</html>', { status: 503, headers: { 'Retry-After': '1' } })
      : new Response(null, { status: 502 });
  };
  try {
    await assert.rejects(() => api('/test-upload', { method: 'POST' }), (err: unknown) =>
      err instanceof ApiError && err.status === 503 && err.retryAt !== undefined && !err.message.includes('<html>'));
    await assert.rejects(() => api('/test-empty'), (err: unknown) => err instanceof ApiError && err.status === 502);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('a busy upload is sent again and the second answer is returned', async () => {
  const original = globalThis.fetch;
  const calls: number[] = [];
  let attempt = 0;
  globalThis.fetch = (async () => {
    attempt += 1;
    calls.push(attempt);
    if (attempt === 1) {
      return new Response(JSON.stringify({ error: { code: 'image_busy', message: 'занято' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '0' },
      });
    }
    return new Response(JSON.stringify({ id: '7' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    const result = await api<{ id: string }>('/posts', { method: 'POST', body: { body: 'x' } });
    assert.equal(result.id, '7');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('a late 401 cannot clear a newer account token or expire its session', async () => {
  const original = globalThis.fetch;
  let finishOld!: (response: Response) => void;
  globalThis.fetch = (async (_input, init) => {
    if (init?.headers && new Headers(init.headers).get('Authorization') === 'Bearer old') {
      return new Promise<Response>(resolve => { finishOld = resolve; });
    }
    return Response.json({ ok: true });
  }) as typeof fetch;
  const expired: number[] = [];
  setUnauthorizedHandler(generation => { expired.push(generation); });
  try {
    advanceSessionGeneration();
    setSessionToken('old');
    const oldRequest = api('/private');
    advanceSessionGeneration();
    setSessionToken('new');
    finishOld(Response.json({ error: { code: 'unauthorized', message: 'expired' } }, { status: 401 }));
    await assert.rejects(oldRequest, StaleSessionError);

    const result = await api<{ ok: boolean }>('/private');
    assert.equal(result.ok, true);
    assert.deepEqual(expired, []);
  } finally {
    setUnauthorizedHandler(undefined);
    clearSessionToken();
    globalThis.fetch = original;
  }
});

test('successful responses and blobs from an old generation are not returned', async () => {
  const original = globalThis.fetch;
  let finishJSON!: (response: Response) => void;
  let finishBlob!: (response: Response) => void;
  globalThis.fetch = (async (input) => new Promise<Response>(resolve => {
    if (String(input).endsWith('/json')) finishJSON = resolve;
    else finishBlob = resolve;
  })) as typeof fetch;
  try {
    advanceSessionGeneration();
    setSessionToken('old');
    const json = api('/json');
    const blob = apiBlob('/blob');
    advanceSessionGeneration();
    setSessionToken('new');
    finishJSON(Response.json({ private: 'old account' }));
    finishBlob(new Response('old account image'));
    await assert.rejects(json, StaleSessionError);
    await assert.rejects(blob, StaleSessionError);
  } finally {
    clearSessionToken();
    globalThis.fetch = original;
  }
});

test('session cancellation interrupts busy retry delay and supports uploads', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (_input, init) => {
    calls += 1;
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer old');
    return new Response(JSON.stringify({ error: { code: 'image_busy', message: 'занято' } }), {
      status: 429,
      headers: { 'Retry-After': '10' },
    });
  }) as typeof fetch;
  try {
    advanceSessionGeneration();
    setSessionToken('old');
    const upload = apiUpload('/upload', new Blob(['x']), 'application/octet-stream');
    advanceSessionGeneration();
    setSessionToken('new');
    await assert.rejects(upload, StaleSessionError);
    assert.equal(calls, 1);
  } finally {
    clearSessionToken();
    globalThis.fetch = original;
  }
});

test('a busy answer without Retry-After is not retried', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ error: { code: 'image_busy', message: 'занято' } }), {
      status: 429,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    await assert.rejects(
      () => api('/posts', { method: 'POST', body: { body: 'x' } }),
      (error: unknown) => error instanceof ApiError && error.status === 429,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});
