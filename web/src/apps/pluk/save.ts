import { FEED_LEVELS, PITY, SPECIES_BY_ID } from './fish.ts';

export const DECOR = [
  { id: 'sand', opensAt: 0, icon: 'water' },
  { id: 'reeds', opensAt: 2, icon: 'potted_plant' },
  { id: 'stones', opensAt: 5, icon: 'image' },
  { id: 'lantern', opensAt: 9, icon: 'light' },
  { id: 'castle', opensAt: 11, icon: 'fort' },
] as const;

export type Decor = typeof DECOR[number]['id'];

/** What a save holds. Missing fields are from older versions, not an error. */
export type Save = {
  name: string;
  meals: number;
  coins: number;
  hatched: string[];
  eggs: number;
  pity: number;
  feed: number;
  decor: Decor;
  day: boolean;
  sound: boolean;
};

export const MAX_NAME_LENGTH = 24;
/** A corruption guard, far beyond normal play, which keeps later arithmetic safe. */
export const MAX_SAVE_COUNTER = 1_000_000_000;

export function saveKey(account: string): string {
  return 'srunal:pluk:1:' + account;
}

function initialSave(name: string): Save {
  return {
    name, meals: 0, coins: 0, hatched: [], eggs: 0, pity: 0, feed: 0,
    decor: 'sand', day: false, sound: false,
  };
}

function boundedInteger(value: unknown, fallback: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) return fallback;
  return Math.min(maximum, Math.max(0, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse each field independently. One damaged value must not erase the other
 * valid progress in the same save, and pre-coin saves keep their earned coins.
 */
export function parseSave(stored: string | null, defaultName: string): Save {
  const initial = initialSave(defaultName);
  if (!stored) return initial;

  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return initial;
  }
  if (!isRecord(value)) return initial;

  const meals = boundedInteger(value.meals, 0, MAX_SAVE_COUNTER);
  const name = typeof value.name === 'string'
    ? value.name.trim().slice(0, MAX_NAME_LENGTH) || defaultName
    : defaultName;
  const hatched: string[] = [];
  if (Array.isArray(value.hatched)) {
    const seen = new Set<string>();
    for (const id of value.hatched) {
      if (typeof id !== 'string' || !SPECIES_BY_ID.has(id) || seen.has(id)) continue;
      seen.add(id);
      hatched.push(id);
      if (hatched.length === SPECIES_BY_ID.size) break;
    }
  }

  return {
    name,
    meals,
    // Saves from before coins existed start with what feeding would have paid.
    coins: boundedInteger(value.coins, meals, MAX_SAVE_COUNTER),
    hatched,
    eggs: boundedInteger(value.eggs, 0, MAX_SAVE_COUNTER),
    pity: boundedInteger(value.pity, 0, PITY),
    feed: boundedInteger(value.feed, 0, FEED_LEVELS.length - 1),
    decor: DECOR.find(item => item.id === value.decor && item.opensAt <= meals)?.id ?? 'sand',
    day: typeof value.day === 'boolean' ? value.day : initial.day,
    sound: typeof value.sound === 'boolean' ? value.sound : initial.sound,
  };
}

export function readSave(key: string, defaultName: string): Save {
  try {
    return parseSave(localStorage.getItem(key), defaultName);
  } catch {
    return initialSave(defaultName);
  }
}
