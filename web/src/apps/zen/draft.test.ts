import assert from 'node:assert/strict';
import test from 'node:test';
import { parseZenDraft, zenDraftKey, ZEN_DRAFT_LIFETIME } from './draft.ts';

test('SruZen drafts are account scoped and expire after seven days', () => {
  const now = Date.UTC(2026, 10, 29);
  const raw = JSON.stringify({ text: 'A difficult conversation', clientId: crypto.randomUUID(), at: now });
  assert.deepEqual(parseZenDraft(raw, now + ZEN_DRAFT_LIFETIME - 1)?.text, 'A difficult conversation');
  assert.equal(parseZenDraft(raw, now + ZEN_DRAFT_LIFETIME), null);
  assert.notEqual(zenDraftKey('1'), zenDraftKey('2'));
  assert.throws(() => zenDraftKey('../other'));
});

test('SruZen rejects malformed or oversized drafts', () => {
  const now = Date.now();
  assert.equal(parseZenDraft('{bad', now), null);
  assert.equal(parseZenDraft(JSON.stringify({ text: 'x'.repeat(4001), clientId: crypto.randomUUID(), at: now }), now), null);
  assert.equal(parseZenDraft(JSON.stringify({ text: 'x', clientId: 'not-a-uuid', at: now }), now), null);
});
