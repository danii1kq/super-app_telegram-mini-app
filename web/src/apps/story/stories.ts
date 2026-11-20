import { queryOptions } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import type { DictKey, Lang } from '@/shared/i18n';

export const STORY_ROOT = '/apps/game/story';
export const STORY_SIMULATION = import.meta.env.DEV && import.meta.env.VITE_STORY_SIMULATION === '1';

export const STORIES = [
  { id: 'zero-rank', title: 'storyZeroTitle', genre: 'storyZeroGenre', description: 'storyZeroDescription', example: 'storyZeroAction', icon: 'auto_awesome' },
  { id: 'last-frequency', title: 'storyFrequencyTitle', genre: 'storyFrequencyGenre', description: 'storyFrequencyDescription', example: 'storyFrequencyAction', icon: 'radio_button_unchecked' },
] as const satisfies readonly { id: string; title: DictKey; genre: DictKey; description: DictKey; example: DictKey; icon: string }[];

export type Story = (typeof STORIES)[number];

export interface StoryMessage {
  role: 'story' | 'player';
  text: string;
  effect?: 'system' | 'radio';
}

export interface StorySave {
  messages: StoryMessage[];
  version: number;
  ai_enabled: boolean;
  ai_local?: boolean;
}

export interface StoryTurn {
  action: string;
  version: number;
  clientId: string;
  localOnly?: true;
}

export function storyQuery(story: Story, lang: Lang, account: string) {
  return queryOptions({
    queryKey: ['story', account, story.id, lang],
    queryFn: ({ signal }) => api<StorySave>(`/story/${story.id}?lang=${lang}`, { signal }),
    staleTime: 10_000,
  });
}

export function sendStoryTurn(story: Story, lang: Lang, { action, version, clientId, localOnly }: StoryTurn) {
  return api<StorySave>(`/story/${story.id}/turn`, {
    method: 'POST', clientId, body: { action, version, lang, consent: !localOnly, local_only: localOnly },
  });
}
