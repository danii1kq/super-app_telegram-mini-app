import test from 'node:test';
import assert from 'node:assert/strict';
import { buttonText, completeTag, coverFirst, moveItem, splitTags, updateReaction, type Picture, type Post } from './model.ts';

test('tags are normalized and duplicates removed', () => {
  assert.deepEqual(splitTags('#Скетч, скетч #line_art'), ['скетч', 'line_art']);
  assert.equal(completeTag('#арт #ске', 'скетч'), '#арт #скетч ');
  assert.equal(buttonText('#ffffff'), '#000000');
  assert.equal(buttonText('#181a20'), '#ffffff');
});
test('reactions preserve contest votes and private save filtering', () => {
  const existing = { id: '7', votes: 12, voted: true, likes: 4, liked: false, saved: true, comments: 2 } as Post;
  const changed = { ...existing, votes: 0, voted: false, liked: true, likes: 5, saved: false };
  const updated = updateReaction([existing], changed);
  assert.equal(updated[0]?.votes, 12);
  assert.equal(updated[0]?.voted, true);
  assert.equal(updated[0]?.likes, 5);
  assert.equal(existing.likes, 4);
  assert.deepEqual(updateReaction([existing], changed, true), []);
});
test('choosing finished artwork preserves process order', () => {
  const pictures = ['1', '2', '3'].map(id => ({ id, width: 10, height: 10, position: 0 } as Picture));
  assert.deepEqual(coverFirst(pictures, '3').map(p => p.id), ['3', '1', '2']);
  assert.deepEqual(pictures.map(p => p.id), ['1', '2', '3']);
  assert.deepEqual(moveItem(['bio', 'gallery', 'pinned'], 2, 0), ['pinned', 'bio', 'gallery']);
  assert.deepEqual(moveItem(['bio'], 0, -1), ['bio']);
});
