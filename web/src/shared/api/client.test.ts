import assert from 'node:assert/strict';
import test from 'node:test';
import { api, ApiError, retryDelay } from './client.ts';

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

test('a long wait cannot freeze the screen', () => {
  assert.equal(retryDelay('600'), 10000);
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
