/**
 * App registry: catalogue apps and the games hub; the calendar is a core section.
 *
 * Each app owns its route and its lazy-loaded module. Adding an app means adding
 * one entry here and its folder under src/apps/<id>.
 *
 * Titles are brand names and stay as they are. Taglines are copy, so they are
 * dictionary keys: an English interface must not show a Russian sentence.
 *
 * The catalogue uses this order for unpinned apps at every width.
 */

import type { DictKey } from '@/shared/i18n';

export type AppId = 'doc' | 'pulse' | 'work' | 'split' | 'game' | 'tinder' | 'skid' | 'art' | 'zen';

export interface AppMeta {
  id: AppId;
  /** Route inside the SruNal shell. */
  path: string;
  title: string;
  /** One sentence shown on the catalogue card. */
  tagline: DictKey;
  icon: string;
  /** False while the app is not implemented: the card says "planned". */
  ready: boolean;
}

export const APPS: readonly AppMeta[] = [
  { id: 'game', path: '/apps/game', title: 'SruGame', tagline: 'appGameTagline', icon: 'sports_esports', ready: true },
  { id: 'tinder', path: '/apps/tinder', title: 'SruTinder', tagline: 'appTinderTagline', icon: 'favorite', ready: true },
  { id: 'skid', path: '/apps/skid', title: 'SruSkid', tagline: 'appSkidTagline', icon: 'shopping_bag', ready: true },
  { id: 'art', path: '/apps/art', title: 'SruArt', tagline: 'appArtTagline', icon: 'palette', ready: true },
  { id: 'doc', path: '/apps/doc', title: 'Docgen', tagline: 'appDocTagline', icon: 'description', ready: true },
  { id: 'work', path: '/apps/work', title: 'SruWork', tagline: 'appWorkTagline', icon: 'work', ready: true },
  { id: 'split', path: '/apps/split', title: 'SruSplit', tagline: 'appSplitTagline', icon: 'receipt_long', ready: true },
  { id: 'pulse', path: '/apps/pulse', title: 'SruPulse', tagline: 'appPulseTagline', icon: 'bolt', ready: true },
  { id: 'zen', path: '/apps/zen', title: 'SruZen', tagline: 'appZenTagline', icon: 'chat_bubble', ready: true },
] as const;

export function appById(id: AppId): AppMeta {
  const found = APPS.find((app) => app.id === id);
  if (!found) throw new Error(`unknown app: ${id}`);
  return found;
}
