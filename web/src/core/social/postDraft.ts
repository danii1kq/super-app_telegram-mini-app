import type { PollDraft } from './PollFields';

export type PostDraft = { text: string; file: File | null; poll?: PollDraft; requestKey?: string; pending?: boolean };
export type PostDraftStore = ReturnType<typeof createPostDraftStore>;
export const emptyPostDraft: PostDraft = { text: '', file: null };

export function createPostDraftStore(initial: PostDraft) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(next: PostDraft) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}
