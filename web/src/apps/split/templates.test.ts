import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteExpenseTemplate,
  EXPENSE_TEMPLATE_LIMIT,
  expenseTemplateStorageKey,
  parseExpenseTemplates,
  readExpenseTemplates,
  reconcileTemplateMembers,
  saveExpenseTemplate,
  type ExpenseTemplate,
} from './templates.ts';

const id = (value = 1): `${string}-${string}-${string}-${string}-${string}` => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const template = (value = 1): ExpenseTemplate => ({ id: id(value), title: 'Dinner', category: 'cafe', memberIds: ['1', '2'] });

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    get: (key: string) => values.get(key) ?? null,
    set: (key: string, value: string) => { values.set(key, value); },
    values,
  };
}

test('device templates are isolated by account and survive a save/delete round trip', () => {
  const storage = memoryStorage();
  const saved = saveExpenseTemplate('1', { title: ' Dinner ', category: 'cafe', memberIds: ['1', '2'] }, storage, id());
  assert.deepEqual(readExpenseTemplates('1', storage), [{ ...template(), title: 'Dinner' }]);
  assert.deepEqual(readExpenseTemplates('2', storage), []);
  assert.equal(expenseTemplateStorageKey('1'), 'srunal.split.expense-templates.v1.1');
  assert.equal(saved.length, 1);
  assert.deepEqual(deleteExpenseTemplate('1', id(), storage), []);
  assert.deepEqual(readExpenseTemplates('1', storage), []);
});

test('storage rejects malformed, oversized and unsafe records instead of guessing', () => {
  assert.deepEqual(parseExpenseTemplates('not json'), []);
  assert.deepEqual(parseExpenseTemplates('{}'), []);
  assert.deepEqual(parseExpenseTemplates(JSON.stringify([{ ...template(), category: 'unknown' }])), []);
  assert.deepEqual(parseExpenseTemplates(JSON.stringify([{ ...template(), memberIds: ['1', '1'] }])), []);
  assert.deepEqual(parseExpenseTemplates(JSON.stringify([{ ...template(), memberIds: ['9223372036854775808'] }])), []);
  assert.deepEqual(parseExpenseTemplates(JSON.stringify([{ ...template(), title: '' }])), []);
  assert.deepEqual(parseExpenseTemplates(JSON.stringify(Array.from({ length: EXPENSE_TEMPLATE_LIMIT + 1 }, (_, index) => template(index + 1)))), []);
  assert.throws(() => saveExpenseTemplate('1', { title: 'x', category: 'other', memberIds: [] }, memoryStorage(), id()));
  assert.throws(() => expenseTemplateStorageKey('../other-account'));
});

test('stale members are reported and never silently replaced with the payer', () => {
  assert.deepEqual(reconcileTemplateMembers(['1', '2', '3'], ['1', '3'], '1'), {
    participants: ['1', '3'], missing: ['2'],
  });
  assert.deepEqual(reconcileTemplateMembers(['2'], ['1'], '1'), {
    participants: ['1'], missing: ['2'],
  });
  assert.deepEqual(reconcileTemplateMembers(['2'], ['1']), {
    participants: [], missing: ['2'],
  });
  assert.deepEqual(reconcileTemplateMembers(['1', '2'], ['1', '2'], '1'), {
    participants: ['1', '2'], missing: [],
  });
});
