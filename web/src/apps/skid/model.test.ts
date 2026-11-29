import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeOffer, almatyDay, buildBundle, compareBasket, discount, filterOffers, inputMoney, listTotal, mergeBundle, parseCatalog, parseSaved, parseSourceFilter, safeSource, staleStore, type Offer } from './model.ts';

const snapshot = JSON.parse(readFileSync(new URL('../../../public/skid/catalog.json', import.meta.url), 'utf8'));
const sample: Offer = { id: 'magnum-1', store: 'magnum', title: 'Молоко 1 л', kind: 'discount', price: 49900, oldPrice: 68500, bonus: null,
  category: '', section: 'dairy', condition: '', startsAt: '2026-11-12', endsAt: '2026-11-18', sourceUrl: 'https://magnum.kz/products/1', image: null };
const now = Date.parse('2026-11-18T12:00:00Z');

test('snapshot keeps the original stores and validates every price, source and local image', () => {
  const catalog = parseCatalog(snapshot);
  for (const id of ['galmart', 'magnum', 'small', 'toimart']) assert.ok(catalog.stores.some(store => store.id === id));
  assert.ok(catalog.offers.length > 0);
  for (const offer of catalog.offers) if (offer.image) assert.ok(readFileSync(new URL('../../../public' + offer.image, import.meta.url)).length > 0);
});

test('a promotion lasts through its final Almaty day, independent of device timezone', () => {
  assert.equal(almatyDay(Date.parse('2026-11-18T19:00:00Z')), '2026-11-19');
  assert.equal(activeOffer(sample, Date.parse('2026-11-18T18:59:59.999Z')), true);
  assert.equal(activeOffer(sample, Date.parse('2026-11-18T19:00:00Z')), false);
  assert.equal(activeOffer(sample, Date.parse('2026-11-11T18:59:59Z')), false);
  assert.equal(staleStore(parseCatalog(snapshot).stores[0]!, Date.parse(snapshot.stores[0].updatedAt) + 49 * 3_600_000), true);
  assert.equal(staleStore({ ...parseCatalog(snapshot).stores[0]!, updatedAt: new Date(now + 6 * 60_000).toISOString() }, now), true);
});

test('price sorting and limits never treat a bonus as a free product', () => {
  const bonus: Offer = { ...sample, id: 'magnum-2', kind: 'bonus', price: null, oldPrice: null, bonus: 110000 };
  const filters = { store: 'all', kind: 'all', query: '', sort: 'price' as const, maxPrice: null };
  assert.deepEqual(filterOffers([bonus, sample], filters, now).map(o => o.id), [sample.id, bonus.id]);
  assert.deepEqual(filterOffers([bonus, sample], { ...filters, maxPrice: 50000 }, now).map(o => o.id), [sample.id]);
  assert.equal(discount(bonus), 0);
  assert.equal(filterOffers([sample], { ...filters, query: 'молоко 1' }, now).length, 1);
  assert.equal(filterOffers([sample], { ...filters, store: 'galmart' }, now).length, 0);
});

test('shopping totals exclude checked, expired, missing and bonus-only offers', () => {
  const items = [{ id: sample.id, title: sample.title, store: sample.store, quantity: 2, checked: false }, { id: 'own-1', title: 'Хлеб', store: null, quantity: 1, checked: false }];
  assert.deepEqual(listTotal(items, [sample], now), { total: 99800, unknown: 1 });
  assert.deepEqual(listTotal(items, [sample], Date.parse('2026-11-19T12:00:00Z')), { total: 0, unknown: 3 });
  assert.deepEqual(listTotal(items.map(i => ({ ...i, checked: true })), [sample], now), { total: 0, unknown: 0 });
});

test('sections filter independently of stores and unknown expiry stays unknown', () => {
  const unknown: Offer = { ...sample, id: 'unknown', section: 'sweets', endsAt: null };
  const expired: Offer = { ...sample, id: 'old', endsAt: '2026-11-17' };
  const filters = { store: 'all', kind: 'all', query: '', sort: 'ending' as const, maxPrice: null };
  assert.deepEqual(filterOffers([unknown, sample, expired], filters, now).map(o => o.id), [sample.id, unknown.id]);
  assert.deepEqual(filterOffers([unknown, sample], { ...filters, section: 'sweets' }, now).map(o => o.id), [unknown.id]);
  assert.deepEqual(filterOffers([unknown, sample, expired], { ...filters, archive: true }, now).map(o => o.id), [expired.id]);
  assert.equal(parseCatalog({ ...snapshot, offers: [unknown] }).offers[0]!.endsAt, null);
  assert.throws(() => parseCatalog({ ...snapshot, offers: [{ ...sample, section: 'not-real' }] }));
});

test('Arzan offers use local cards and keep per-offer verification without an invented deadline', () => {
  const offer: Offer = { ...sample, source: 'arzan', channel: 'online', priceFrom: true,
    verifiedAt: '2026-11-18T12:00:00Z', endsAt: null, sourceUrl: 'https://arzan.kz/ru/almaty/p/63cec405-137a-4fdf-a282-dc21225704ad' };
  const parsed = parseCatalog({ ...snapshot, offers: [offer] }).offers[0]!;
  assert.equal(parsed.source, 'arzan');
  assert.equal(parsed.endsAt, null);
  assert.equal(activeOffer(parsed, now), true);
  assert.equal(activeOffer(parsed, now + 49 * 3_600_000), false);
  assert.equal(activeOffer({ ...parsed, verifiedAt: new Date(now + 6 * 60_000).toISOString() }, now), false);
  for (const changes of [{ verifiedAt: 'broken' }, { priceFrom: 'yes' }, { channel: 'unknown' }]) {
    assert.throws(() => parseCatalog({ ...snapshot, offers: [{ ...offer, ...changes }] }));
  }
});

test('source switching separates official and Arzan offers while combining with existing filters', () => {
  const arzan: Offer = { ...sample, id: 'arzan-1', source: 'arzan', verifiedAt: new Date(now).toISOString(), price: 29900 };
  const filters = { store: 'all', kind: 'all', query: '', sort: 'price' as const, maxPrice: null };
  const offers = [sample, arzan];
  assert.deepEqual(filterOffers(offers, { ...filters, source: 'all' }, now).map(o => o.id), [arzan.id, sample.id]);
  assert.deepEqual(filterOffers(offers, { ...filters, source: 'official' }, now).map(o => o.id), [sample.id]);
  assert.deepEqual(filterOffers(offers, { ...filters, source: 'arzan', section: 'dairy', query: 'молоко', maxPrice: 30000 }, now).map(o => o.id), [arzan.id]);
  assert.equal(filterOffers(offers, { ...filters, source: 'official', maxPrice: 30000 }, now).length, 0);
  const ended = offers.map(o => ({ ...o, endsAt: '2026-11-17' }));
  assert.deepEqual(filterOffers(ended, { ...filters, source: 'official', archive: true }, now).map(o => o.id), [sample.id]);
  assert.deepEqual(listTotal([{ id: arzan.id, title: arzan.title, store: arzan.store, quantity: 1, checked: false }], offers, now), { total: 29900, unknown: 0 });
});

test('opening without a source selects our feed while explicit source links still work', () => {
  assert.equal(parseSourceFilter(null), 'official');
  assert.equal(parseSourceFilter(''), 'official');
  assert.equal(parseSourceFilter('invalid'), 'official');
  for (const source of ['official', 'all', 'arzan'] as const) assert.equal(parseSourceFilter(source), source);
});

test('malformed local data cannot break the page or create negative quantities', () => {
  assert.deepEqual(parseSaved('{broken'), { favorites: [], items: [] });
  assert.deepEqual(parseSaved(JSON.stringify({ favorites: ['x', 'x', 3], items: [{ id: 'x', title: 'milk', store: 'magnum', quantity: -1, checked: false }] })), { favorites: ['x'], items: [] });
});

test('basket comparison ranks complete exact-SKU baskets above cheaper partial totals', () => {
  const key = 'arzan:63cec405-137a-4fdf-a282-dc21225704ad';
  const key2 = 'arzan:7507364c-22e9-4759-abd7-a5c6d54c11bf';
  const offers: Offer[] = [{ ...sample, productKey: key, verifiedAt: new Date(now).toISOString() },
    { ...sample, id: 'second', title: 'Другой товар', productKey: key2, price: 100000, verifiedAt: new Date(now).toISOString() }];
  const catalog = parseCatalog({ ...snapshot, offers, quotes: [
    { productKey: key, store: 'small', price: 100000, verifiedAt: new Date(now).toISOString(), channel: 'online' },
    { productKey: key2, store: 'small', price: 150000, verifiedAt: new Date(now).toISOString(), channel: 'online' },
    { productKey: key, store: 'galmart', price: 9900, verifiedAt: new Date(now).toISOString(), channel: 'online' },
  ] });
  const items = offers.map(o => ({ id: o.id, title: o.title, store: o.store, quantity: 1, checked: false }));
  const result = compareBasket(items, catalog, now);
  assert.deepEqual(result.rows.map(row => [row.store.id, row.total, row.complete]), [['magnum', 149900, true], ['small', 250000, true], ['galmart', 9900, false]]);
  assert.equal(result.saving, 100100);
  assert.equal(compareBasket([...items, { id: 'own', title: 'Хлеб', store: null, quantity: 1, checked: false }], catalog, now).saving, 0);
  assert.equal(compareBasket(items.map(row => ({ ...row, checked: true })), catalog, now).rows.length, 0);
  assert.equal(compareBasket(items, { ...catalog, quotes: catalog.quotes.map(q => ({ ...q, verifiedAt: new Date(now - 49 * 3_600_000).toISOString() })) }, now).rows.length, 1);
});

test('budget bundles respect exact totals, source, expiry and canonical product identity', () => {
  const key = 'arzan:63cec405-137a-4fdf-a282-dc21225704ad';
  const offers: Offer[] = [
    { ...sample, id: 'sweet1', title: 'Чипсы паприка', section: 'sweets', price: 10000, productKey: key },
    { ...sample, id: 'same-sweet', title: 'Чипсы паприка', section: 'sweets', source: 'arzan', verifiedAt: new Date(now).toISOString(), price: 5000, productKey: key },
    { ...sample, id: 'sweet2', title: 'Крекер солёный', section: 'sweets', price: 20000 },
    { ...sample, id: 'drink', title: 'Лимонад', section: 'drinks', price: 5000 },
    { ...sample, id: 'old', section: 'sweets', price: 1, endsAt: '2026-11-17' },
  ];
  const bundle = buildBundle(offers, 'cinema', 30000, 'all', now)!;
  assert.equal(bundle.total, 30000);
  assert.deepEqual(bundle.offers.map(o => o.id), ['same-sweet', 'sweet2', 'drink']);
  assert.equal(buildBundle(offers, 'cinema', 29999, 'all', now), null);
  assert.equal(buildBundle(offers, 'cinema', 30000, 'official', now), null);
  assert.equal(buildBundle(offers, 'basics', 100000, 'all', now), null);
  assert.equal(buildBundle(offers, 'cinema', -1, 'all', now), null);
});

test('movie snacks, tea desserts and breakfast staples are not interchangeable', () => {
  const offer = (id: string, title: string, section: string, price: number): Offer => ({ ...sample, id, title, section, price });
  const offers = [offer('cake', 'Пирожное картошка', 'sweets', 19900), offer('bakery', 'Круассан с шоколадом', 'sweets', 19900), offer('coffee', 'Кофе MacCoffee 3в1 20 г', 'drinks', 9900),
    offer('chips', 'Картофельные чипсы Cheers', 'produce', 30000), offer('cracker', 'Крекер TUC паприка', 'sweets', 25000), offer('soda', 'Напиток Pepsi 1 л', 'drinks', 15000),
    offer('milk', 'Молоко 1 л', 'dairy', 20000), offer('oats', 'Каша овсяная', 'grocery', 30000), offer('eggs', 'Яйца 10 шт', 'grocery', 35000), offer('sauce', 'Соус соевый', 'grocery', 100),
    { ...offer('tiny-juice', 'Сок детский 200 мл', 'drinks', 100), unitPrice: { price: 500, unit: 'l' as const } }];
  assert.deepEqual(buildBundle(offers, 'cinema', 300000, 'all', now)!.offers.map(o => o.id), ['cracker', 'chips', 'soda']);
  assert.deepEqual(buildBundle(offers, 'tea', 300000, 'all', now)!.offers.map(o => o.id), ['cake', 'bakery', 'coffee']);
  assert.deepEqual(buildBundle(offers, 'breakfast', 300000, 'all', now)!.offers.map(o => o.id), ['milk', 'bakery', 'eggs']);
});

test('money input is exact in minor units and rejects excessive decimals and unsafe amounts', () => {
  assert.equal(inputMoney('499,95'), 49995);
  assert.equal(inputMoney('0.01'), 1);
  assert.equal(inputMoney('100'), 10000);
  for (const bad of ['', '0', '-2', '1.001', 'NaN', 'Infinity', '1e6', '999999999999999999']) assert.equal(inputMoney(bad), null, bad);
});

test('adding a bundle is atomic and bought quantities are reset for the new trip', () => {
  const row = { id: sample.id, title: sample.title, store: sample.store, quantity: 99, checked: false };
  assert.equal(mergeBundle([row], [{ ...sample, id: 'new' }, sample]), null);
  assert.equal(row.quantity, 99);
  assert.deepEqual(mergeBundle([{ ...row, checked: true }], [sample]), [{ ...row, quantity: 1, checked: false }]);
  const full = Array.from({ length: 500 }, (_, i) => ({ ...row, id: 'row-' + i, quantity: 1 }));
  assert.equal(mergeBundle(full, [sample]), null);
  assert.equal(full.length, 500);
});

test('catalogue rejects script links, unknown sources, invalid dates and zero-priced bonus products', () => {
  assert.equal(safeSource('javascript:alert(1)'), false);
  assert.equal(safeSource('https://magnum.kz.evil.test/'), false);
  assert.throws(() => parseCatalog({ ...snapshot, stores: [{ ...snapshot.stores[0], updatedAt: 'broken' }] }));
  for (const changes of [{ sourceUrl: 'javascript:alert(1)' }, { price: -100 }, { endsAt: '2026-02-30' }, { kind: 'bonus', price: 0, bonus: 100 }, { unitPrice: { price: -1, unit: 'kg' } }, { productKey: 'arzan:' + '-'.repeat(36) }]) {
    assert.throws(() => parseCatalog({ ...snapshot, offers: [{ ...sample, ...changes }] }));
  }
});
