import type { FishKind } from './AquariumWater';

/**
 * The fish pool, the coins, and the eggs.
 *
 * Two currencies, on purpose.
 *
 * `meals` is experience. It grows the fish you already have and hands over the
 * first few, so a new player gets fish just by feeding and never meets a wall.
 *
 * `coins` is money. It buys eggs and better food. A player who has grown
 * everything still has a reason to keep feeding, and a player who wants a
 * specific fish can save for it instead of hoping.
 *
 * Keeping them apart is what stops the game from becoming a slot machine with
 * a fish tank painted on it: feeding always moves you forward, and the egg is
 * a purchase you chose to make, not the only way to progress.
 */

export type Rarity = 'common' | 'rare' | 'legendary';

export type Species = {
  id: string;
  kind: FishKind;
  rarity: Rarity;
  /**
   * Feedings that hand this fish over for free.
   *
   * Absent means the fish only comes out of an egg. The first six keep their
   * thresholds so an existing save keeps the fish it earned.
   */
  opensAt?: number;
  /** Feedings after which a fish of this species is fully grown. */
  growsAt: number;
};

export const POOL: readonly Species[] = [
  // Earned by feeding. These are the ones a player meets in the first minute.
  { id: 'gold', kind: 'gold', rarity: 'common', opensAt: 0, growsAt: 3 },
  { id: 'pearl', kind: 'pearl', rarity: 'common', opensAt: 3, growsAt: 7 },
  { id: 'blue', kind: 'blue', rarity: 'common', opensAt: 6, growsAt: 10 },
  { id: 'school', kind: 'school', rarity: 'common', opensAt: 12, growsAt: 17 },
  { id: 'bottom', kind: 'bottom', rarity: 'rare', opensAt: 16, growsAt: 24 },
  { id: 'curious', kind: 'curious', rarity: 'rare', opensAt: 22, growsAt: 30 },

  // Eggs only. A new species is a palette and a habit, not a new sprite, which
  // is why the pool can be this size at all.
  { id: 'ember', kind: 'ember', rarity: 'common', growsAt: 4 },
  { id: 'mint', kind: 'mint', rarity: 'common', growsAt: 5 },
  { id: 'violet', kind: 'violet', rarity: 'rare', growsAt: 8 },
  { id: 'shadow', kind: 'shadow', rarity: 'rare', growsAt: 9 },
  { id: 'koi', kind: 'koi', rarity: 'legendary', growsAt: 12 },
  { id: 'ghost', kind: 'ghost', rarity: 'legendary', growsAt: 14 },
];

export const SPECIES_BY_ID = new Map(POOL.map(item => [item.id, item]));

/** Coins for one flake eaten. */
const COIN_PER_FLAKE = 1;
/** A pellet is a bigger mouthful, so it pays a little more. */
const COIN_PELLET_BONUS = 1;

/** The first egg, and how much each one after it adds. */
const EGG_BASE_COST = 40;
const EGG_COST_STEP = 15;
const MAX_EGG_COST = Number.MAX_SAFE_INTEGER;

/**
 * Eggs opened without a new fish before the next one is guaranteed to be new.
 *
 * This is the line between a gacha and a slot machine. Without it a player can
 * open ten eggs and get nothing, which is not a game, it is a bad mood.
 */
export const PITY = 5;

const ODDS: Record<Rarity, number> = { common: .70, rare: .24, legendary: .06 };

/** What a duplicate pays back, so a bad egg costs less than a whole egg. */
const REFUND: Record<Rarity, number> = { common: 8, rare: 20, legendary: 60 };

/**
 * Food upgrades.
 *
 * The spend that competes with eggs: better food pays more per flake, so the
 * choice is between a new fish now and a faster income later.
 */
export const FEED_LEVELS = [
  { cost: 0, bonus: 0 },
  { cost: 60, bonus: 1 },
  { cost: 150, bonus: 2 },
  { cost: 320, bonus: 3 },
] as const;

export function eggCost(opened: number): number {
  return Math.min(MAX_EGG_COST, EGG_BASE_COST + EGG_COST_STEP * opened);
}

export function feedBonus(level: number): number {
  return FEED_LEVELS[Math.min(Math.max(0, level), FEED_LEVELS.length - 1)]!.bonus;
}

export function coinsForFlake(level: number, pellet: boolean): number {
  return COIN_PER_FLAKE + feedBonus(level) + (pellet ? COIN_PELLET_BONUS : 0);
}

/** The next food upgrade, or null when the food is as good as it gets. */
export function nextFeedLevel(level: number): { cost: number; bonus: number } | null {
  const next = FEED_LEVELS[level + 1];
  return next ? { cost: next.cost, bonus: next.bonus } : null;
}

export type Hatch = {
  species: Species;
  /** True when the player already had this fish. */
  duplicate: boolean;
  /** Coins paid back for a duplicate. */
  refund: number;
};

function rollRarity(random: () => number): Rarity {
  const roll = random();
  if (roll < ODDS.legendary) return 'legendary';
  if (roll < ODDS.legendary + ODDS.rare) return 'rare';
  return 'common';
}

/**
 * Hatch one egg.
 *
 * Rarity is rolled first, then a fish of that rarity. If every fish of that
 * rarity is already in the tank the egg is a duplicate and pays part of itself
 * back. After PITY eggs without anything new, the roll is taken from the fish
 * the player is missing instead, so the counter always resolves.
 */
export function hatch(
  owned: ReadonlySet<string>,
  pity: number,
  random: () => number = Math.random,
): Hatch {
  const unowned = POOL.filter(item => !owned.has(item.id));

  // Everything collected: the egg is worth its best refund and nothing more.
  if (!unowned.length) {
    return { species: POOL[POOL.length - 1]!, duplicate: true, refund: REFUND.legendary };
  }

  let rarity: Rarity;
  if (pity >= PITY) {
    // Guaranteed something new: pick from what is missing, weighted by rarity
    // so a legendary is still the rarest thing to complete a collection with.
    const weights = unowned.map(item => ODDS[item.rarity]);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let roll = random() * total;
    let picked = unowned[unowned.length - 1]!;
    for (let i = 0; i < unowned.length; i++) {
      roll -= weights[i]!;
      if (roll <= 0) { picked = unowned[i]!; break; }
    }
    return { species: picked, duplicate: false, refund: 0 };
  }

  rarity = rollRarity(random);
  const candidates = POOL.filter(item => item.rarity === rarity);
  const fresh = candidates.filter(item => !owned.has(item.id));

  if (fresh.length) {
    return { species: fresh[Math.floor(random() * fresh.length)]!, duplicate: false, refund: 0 };
  }
  const dupe = candidates[Math.floor(random() * candidates.length)] ?? POOL[0]!;
  return { species: dupe, duplicate: true, refund: REFUND[rarity] };
}

/** The fish a save owns: earned by feeding, plus everything hatched. */
export function ownedFish(meals: number, hatched: readonly string[]): Set<string> {
  const owned = new Set(hatched.filter(id => SPECIES_BY_ID.has(id)));
  for (const item of POOL) {
    if (item.opensAt !== undefined && item.opensAt <= meals) owned.add(item.id);
  }
  return owned;
}
