import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { clearPrivateQueries, isPrivateQuery, SessionGeneration } from './sessionLifecycle.ts';

test('session generation aborts the old requests and never makes them current again', () => {
  const sessions = new SessionGeneration();
  const first = sessions.current;
  const firstSignal = sessions.signal;
  assert.equal(sessions.isCurrent(first), true);

  const second = sessions.next();
  assert.notEqual(second, first);
  assert.equal(firstSignal.aborted, true);
  assert.equal(sessions.signal.aborted, false);
  assert.equal(sessions.isCurrent(first), false);
  assert.equal(sessions.isCurrent(second), true);

  sessions.next();
  assert.equal(sessions.isCurrent(second), false);
});

test('private query cleanup removes every account query but preserves public config', () => {
  const cache = new QueryClient();
  const keys = [
    ['social', 'feed'], ['moderation', 'users'], ['activity', 'me'], ['today', 'me'],
    ['notes', 'list'], ['split', 'groups'], ['day', 'events'], ['art', 'me'],
    ['tinder', 'deck'], ['work', 'mine'], ['collections', 'me'], ['skid', 'watches'],
    ['public-config'],
  ];
  for (const queryKey of keys) cache.setQueryData(queryKey, { private: queryKey[0] !== 'public-config' });

  clearPrivateQueries(cache);

  assert.deepEqual(cache.getQueryData(['public-config']), { private: false });
  for (const queryKey of keys.slice(0, -1)) assert.equal(cache.getQueryData(queryKey), undefined);
  assert.equal(isPrivateQuery({ queryKey: ['public-config'] }), false);
  cache.clear();
});

test('cleanup is synchronous and cannot remove a query created by the next account', () => {
  const cache = new QueryClient();
  cache.setQueryData(['notes', 'old-account'], { text: 'private' });
  clearPrivateQueries(cache);
  cache.setQueryData(['notes', 'new-account'], { text: 'new private data' });
  assert.deepEqual(cache.getQueryData(['notes', 'new-account']), { text: 'new private data' });
  cache.clear();
});
