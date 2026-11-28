import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FEED_LEVELS, PITY } from './fish.ts';
import { MAX_NAME_LENGTH, MAX_SAVE_COUNTER, parseSave, saveKey } from './save.ts';

const initial = {
  name: 'Искра', meals: 0, coins: 0, hatched: [], eggs: 0, pity: 0, feed: 0,
  decor: 'sand', day: false, sound: false,
};

test('the versioned account key remains unchanged', () => {
  assert.equal(saveKey('account-42'), 'srunal:pluk:1:account-42');
});

test('missing, malformed and non-object saves fall back to a fresh save', () => {
  for (const stored of [null, '', '{broken', 'null', '[]', '"save"', '42']) {
    assert.deepEqual(parseSave(stored, 'Искра'), initial);
  }
});

test('legacy partial saves retain progress and receive coins earned by meals', () => {
  assert.deepEqual(parseSave(JSON.stringify({
    name: '  Плюк  ', meals: 7, hatched: ['ghost'], day: true,
  }), 'Искра'), {
    ...initial,
    name: 'Плюк', meals: 7, coins: 7, hatched: ['ghost'], day: true,
  });
});

test('one malformed field does not erase other valid progress', () => {
  const save = parseSave(JSON.stringify({
    name: 'Искра', meals: 22, coins: 300, hatched: ['ghost'], eggs: 'many',
    pity: null, feed: false, decor: 'lantern', day: true, sound: true,
  }), 'Другое');
  assert.deepEqual(save, {
    name: 'Искра', meals: 22, coins: 300, hatched: ['ghost'], eggs: 0,
    pity: 0, feed: 0, decor: 'lantern', day: true, sound: true,
  });
});

test('hatched fish are restricted to known species and deduplicated in save order', () => {
  const save = parseSave(JSON.stringify({
    hatched: ['ghost', 'unknown', 'ghost', 'gold', 42, 'koi', null, 'gold'],
  }), 'Искра');
  assert.deepEqual(save.hatched, ['ghost', 'gold', 'koi']);
});

test('counters are integers within safe game bounds', () => {
  const save = parseSave(JSON.stringify({
    meals: -10, coins: 1e100, eggs: 3.5, pity: 999, feed: 999,
  }), 'Искра');
  assert.equal(save.meals, 0);
  assert.equal(save.coins, MAX_SAVE_COUNTER);
  assert.equal(save.eggs, 0);
  assert.equal(save.pity, PITY);
  assert.equal(save.feed, FEED_LEVELS.length - 1);

  const wrongTypes = parseSave(JSON.stringify({
    meals: '12', coins: null, eggs: true, pity: -2, feed: -1,
  }), 'Искра');
  assert.deepEqual(wrongTypes, initial);
});

test('decor must be known and unlocked by the sanitized meal count', () => {
  assert.equal(parseSave('{"meals":4,"decor":"stones"}', 'Искра').decor, 'sand');
  assert.equal(parseSave('{"meals":5,"decor":"stones"}', 'Искра').decor, 'stones');
  assert.equal(parseSave('{"meals":11,"decor":"castle"}', 'Искра').decor, 'castle');
  assert.equal(parseSave('{"meals":100,"decor":"unknown"}', 'Искра').decor, 'sand');
});

test('names are trimmed, bounded and replaced when empty or not a string', () => {
  assert.equal(parseSave(`{"name":"${'я'.repeat(80)}"}`, 'Искра').name.length, MAX_NAME_LENGTH);
  assert.equal(parseSave('{"name":"   "}', 'Искра').name, 'Искра');
  assert.equal(parseSave('{"name":42}', 'Искра').name, 'Искра');
});
