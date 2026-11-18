import definitions from '../../../../backend/internal/apps/skid/sections.json' with { type: 'json' };

export const SECTIONS = definitions;
export const STORE_IDS = ['magnum', 'small', 'toimart', 'galmart', 'arbuz', 'astore', 'carefood', 'ryadom', 'fixprice', 'magnumgo', 'metro', 'detmir', 'lavka'] as const;
export type StoreId = typeof STORE_IDS[number];
export type OfferKind = 'discount' | 'bonus' | 'promotion';
export interface Store {
  id: StoreId;
  name: string;
  url: string;
  catalogUrl: string;
  channel: 'store' | 'online';
  updatedAt?: string;
  status: 'ok' | 'unavailable';
  catalogStartsAt?: string;
  catalogEndsAt?: string;
}
export interface Offer {
  id: string;
  store: StoreId;
  title: string;
  kind: OfferKind;
  price: number | null;
  oldPrice: number | null;
  bonus: number | null;
  category: string;
  section: string;
  condition: string;
  startsAt: string | null;
  endsAt: string | null;
  sourceUrl: string;
  image: string | null;
  source?: 'arzan';
  channel?: 'online' | 'store';
  priceFrom?: boolean;
  verifiedAt?: string;
}
export interface Catalog {
  version: 1;
  city: 'almaty';
  generatedAt: string;
  stores: Store[];
  offers: Offer[];
}
export interface ListItem { id: string; title: string; store: StoreId | null; quantity: number; checked: boolean }
export interface Saved { favorites: string[]; items: ListItem[] }
export type Sort = 'discount' | 'price' | 'ending';
export type SourceFilter = 'all' | 'official' | 'arzan';
export function parseSourceFilter(value: string | null): SourceFilter {
  return value === 'all' || value === 'arzan' ? value : 'official';
}
export function matchesSource(offer: Offer, source: SourceFilter): boolean {
  return source === 'all' || (offer.source === 'arzan' ? 'arzan' : 'official') === source;
}

const sourceHosts = new Set(['magnum.kz', 'www.magnum.kz', 'small.kz', 'minio.skiftrade.kz', 'www.toimart.kz', 'galmart.kz', 'arzan.kz']);
export function safeSource(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { const url = new URL(value); return url.protocol === 'https:' && sourceHosts.has(url.hostname) && !url.username && !url.password; }
  catch { return false; }
}
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function storeId(value: unknown): value is StoreId { return STORE_IDS.includes(value as StoreId); }
function amount(value: unknown): value is number { return Number.isSafeInteger(value) && (value as number) > 0 && (value as number) < 10_000_000_000; }
function day(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parseCatalog(value: unknown): Catalog {
  if (!record(value) || value.version !== 1 || value.city !== 'almaty' || typeof value.generatedAt !== 'string'
    || !Number.isFinite(Date.parse(value.generatedAt)) || !Array.isArray(value.stores) || !Array.isArray(value.offers)) throw new Error('Invalid SruSkid catalogue');
  const stores: Store[] = [];
  for (const raw of value.stores) {
    if (!record(raw) || !storeId(raw.id) || typeof raw.name !== 'string' || !safeSource(raw.url) || !safeSource(raw.catalogUrl)
      || !['store', 'online'].includes(String(raw.channel)) || !['ok', 'unavailable'].includes(String(raw.status))
      || raw.updatedAt !== undefined && (typeof raw.updatedAt !== 'string' || !Number.isFinite(Date.parse(raw.updatedAt)))
      || raw.catalogStartsAt !== undefined && !day(raw.catalogStartsAt) || raw.catalogEndsAt !== undefined && !day(raw.catalogEndsAt)) throw new Error('Invalid SruSkid store');
    if (stores.some(store => store.id === raw.id)) throw new Error('Duplicate store');
    stores.push(raw as unknown as Store);
  }
  const offers: Offer[] = [];
  const ids = new Set<string>();
  for (const raw of value.offers) {
    if (!record(raw) || typeof raw.id !== 'string' || ids.has(raw.id) || !stores.some(store => store.id === raw.store)
      || typeof raw.title !== 'string' || !raw.title.trim() || !['discount', 'bonus', 'promotion'].includes(String(raw.kind))
      || !safeSource(raw.sourceUrl) || raw.endsAt !== null && !day(raw.endsAt) || raw.startsAt !== null && !day(raw.startsAt)
      || raw.startsAt && raw.endsAt && String(raw.startsAt) > raw.endsAt
      || raw.section !== undefined && !SECTIONS.some(section => section.id === raw.section)
      || raw.source !== undefined && raw.source !== 'arzan' || raw.channel !== undefined && !['online', 'store'].includes(String(raw.channel))
      || raw.priceFrom !== undefined && typeof raw.priceFrom !== 'boolean'
      || raw.verifiedAt !== undefined && (typeof raw.verifiedAt !== 'string' || !Number.isFinite(Date.parse(raw.verifiedAt)))
      || raw.price !== null && !amount(raw.price) || raw.oldPrice !== null && !amount(raw.oldPrice)
      || raw.bonus !== null && !amount(raw.bonus) || typeof raw.condition !== 'string' || typeof raw.category !== 'string'
      || raw.image !== null && (typeof raw.image !== 'string' || !/^\/skid\/images\/[a-f0-9]+\.(webp|png|jpg|jpeg)$/.test(raw.image))
      || raw.kind === 'discount' && !amount(raw.price) || raw.kind === 'bonus' && (!amount(raw.bonus) || raw.price !== null)) throw new Error('Invalid SruSkid offer');
    ids.add(raw.id);
    offers.push({ ...raw, section: typeof raw.section === 'string' ? raw.section : 'other' } as unknown as Offer);
  }
  return { version: 1, city: 'almaty', generatedAt: value.generatedAt, stores, offers };
}

export function almatyDay(now = Date.now()): string {
  return new Date(now + 5 * 60 * 60_000).toISOString().slice(0, 10);
}
export function activeOffer(offer: Offer, now = Date.now()): boolean {
  const today = almatyDay(now);
  if (offer.source === 'arzan' && (!offer.verifiedAt || now - Date.parse(offer.verifiedAt) > 48 * 60 * 60_000)) return false;
  return (!offer.endsAt || offer.endsAt >= today) && (!offer.startsAt || offer.startsAt <= today);
}
export function archivedOffer(offer: Offer, now = Date.now()): boolean { return !!offer.endsAt && offer.endsAt < almatyDay(now); }
export function staleStore(store: Store, now = Date.now()): boolean {
  return !store.updatedAt || !Number.isFinite(Date.parse(store.updatedAt)) || now - Date.parse(store.updatedAt) > 48 * 60 * 60_000;
}
export function discount(offer: Offer): number {
  return offer.price && offer.oldPrice && offer.oldPrice > offer.price ? Math.floor((1 - offer.price / offer.oldPrice) * 100) : 0;
}
export function searchText(value: string): string { return value.toLocaleLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
export function filterOffers(offers: Offer[], options: { store: string; kind: string; query: string; sort: Sort; maxPrice: number | null; section?: string; archive?: boolean; source?: SourceFilter }, now = Date.now()): Offer[] {
  const words = searchText(options.query).split(' ').filter(Boolean);
  return offers.filter(offer => (options.archive ? archivedOffer(offer, now) : activeOffer(offer, now)) && (options.store === 'all' || offer.store === options.store)
    && matchesSource(offer, options.source ?? 'all')
    && (!options.section || options.section === 'all' || offer.section === options.section)
    && (options.kind === 'all' || offer.kind === options.kind)
    && (options.maxPrice === null || offer.price !== null && offer.price <= options.maxPrice)
    && words.every(word => searchText(offer.title + ' ' + offer.category).includes(word)))
    .sort((a, b) => options.sort === 'price' ? (a.price ?? Infinity) - (b.price ?? Infinity) || a.title.localeCompare(b.title)
      : options.sort === 'ending' ? (a.endsAt ?? '9999').localeCompare(b.endsAt ?? '9999') || discount(b) - discount(a) : discount(b) - discount(a) || a.title.localeCompare(b.title));
}

export function parseSaved(raw: string | null): Saved {
  try {
    const data: unknown = JSON.parse(raw ?? '{}');
    if (!record(data)) return { favorites: [], items: [] };
    const favorites = Array.isArray(data.favorites) ? [...new Set(data.favorites.filter((id): id is string => typeof id === 'string' && id.length < 150))].slice(0, 1000) : [];
    const items: ListItem[] = [];
    if (Array.isArray(data.items)) for (const item of data.items.slice(0, 500)) {
      if (record(item) && typeof item.id === 'string' && typeof item.title === 'string' && item.title.trim()
        && item.title.length <= 300 && (item.store === null || storeId(item.store)) && Number.isInteger(item.quantity)
        && Number(item.quantity) > 0 && Number(item.quantity) <= 99 && typeof item.checked === 'boolean' && !items.some(row => row.id === item.id)) items.push(item as unknown as ListItem);
    }
    return { favorites, items };
  } catch { return { favorites: [], items: [] }; }
}
export function listTotal(items: ListItem[], offers: Offer[], now = Date.now()): { total: number; unknown: number } {
  let total = 0, unknown = 0;
  for (const item of items.filter(row => !row.checked)) {
    const offer = offers.find(row => row.id === item.id && activeOffer(row, now));
    if (offer?.price) total += offer.price * item.quantity;
    else unknown += item.quantity;
  }
  return { total, unknown };
}
