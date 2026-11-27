import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCollections, withoutCollectionRef } from './model.ts';

test('collections deduplicate by source and keep identifiers as bounded strings', () => {
  const id = 'd6d91fc0-40f9-4b8a-a680-6d29cc782242';
  const invalid = { source: 'feed', id: '9223372036854775808' };
  const feed = { source: 'feed', id: '31' } as const;
  const art = { source: 'art', id: '31' } as const;
  const folders = parseCollections(JSON.stringify([
    { id, name: ' Sketches ', items: [feed, feed, art, invalid, { source: 'art', id: '../x' }] },
    { id: 'bad', name: 'Bad', items: [] },
    { id: '99a0372e-4c33-4cb3-a67a-7f01948c69bc', name: 'More', items: [feed, art] },
  ]));
  assert.deepEqual(folders[0], { id, name: 'Sketches', items: [feed, art] });
  assert.equal(folders.length, 2);
  assert.deepEqual(withoutCollectionRef(folders, feed, id).map(folder => folder.items), [[art], [feed, art]]);
  assert.deepEqual(withoutCollectionRef(folders, feed).map(folder => folder.items), [[art], [art]]);
  assert.deepEqual(parseCollections('{'), []);
});
