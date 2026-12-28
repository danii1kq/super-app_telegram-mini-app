import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDateTime, weekdayName } from './date.ts';

test('Today shows Kazakh weekday names even without locale data in the WebView', () => {
  assert.equal(weekdayName(new Date(2026, 11, 28), 'kk'), 'дүйсенбі');
  assert.equal(weekdayName(new Date(2027, 0, 1), 'kk'), 'жұма');
});

test('reused formats match the date and time conventions of each language', () => {
  const date = new Date(2026, 11, 7, 14, 20);
  const options = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const;
  for (const [lang, locale] of [['ru', 'ru-RU'], ['en', 'en-GB']] as const) {
    assert.equal(formatDateTime(date, lang), date.toLocaleString(locale, options));
  }
  assert.equal(formatDateTime(date, 'kk'), '7 жел, 14:20');
  assert.doesNotThrow(() => formatDateTime('invalid', 'ru'));
});
