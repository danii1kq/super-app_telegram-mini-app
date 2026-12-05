import { createContext, useContext, useLayoutEffect, useRef, type RefObject } from 'react';
import { swipeAxis } from './tabSwipe';
import type { MeetingSlot } from '@/apps/day/meetingSlots';
import type { PostDraftStore } from '@/core/social/postDraft';

export type Position = { top: number; anchor?: { id: string; offset: number } };
type TabMemory = {
  positions: Map<string, Position>;
  feedTo: string;
  checkedFeeds: Set<string>;
  calendar?: { selected: Date; month: Date; gridOpen?: boolean };
  meetingSlots?: MeetingSlot[];
  postDraft?: PostDraftStore;
  artFeed?: { to: string; last?: Position; history: Map<string, Position> };
};

export function newTabMemory(): TabMemory {
  return { positions: new Map(), feedTo: '/feed', checkedFeeds: new Set() };
}

export const TabMemoryContext = createContext<TabMemory | undefined>(undefined);

export function useTabMemory() {
  return useContext(TabMemoryContext);
}

export function feedTabLocation(search: string): string {
  const input = new URLSearchParams(search);
  const filters = new URLSearchParams();
  const view = input.get('view');
  const query = input.get('q');
  if (view === 'saved' || view === 'friends') filters.set('view', view);
  if (query) filters.set('q', query);
  return filters.size ? `/feed?${filters}` : '/feed';
}

export function firstVisiblePost(content: HTMLElement) {
  const posts = content.querySelectorAll<HTMLElement>('[data-feed-post]');
  const top = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
  let first = 0;
  let end = posts.length;
  while (first < end) {
    const middle = (first + end) >>> 1;
    if (posts.item(middle).getBoundingClientRect().bottom <= top) first = middle + 1;
    else end = middle;
  }
  const post = posts[first];
  const id = post?.dataset.feedPost;
  if (!id) return undefined;
  const offset = post.getBoundingClientRect().top;
  const bottomBar = document.querySelector('[data-bottom-navigation]')?.getBoundingClientRect().top ?? window.innerHeight;
  return offset < bottomBar ? { id, offset } : undefined;
}

export function useTabScroll(memory: TabMemory, tab: string | undefined, path: string, root: RefObject<HTMLDivElement | null>) {
  const capture = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = previous; };
  }, []);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const content = root.current;
    if (!tab || !content) return;
    const feed = path === '/feed';
    const search = feed && (tab.startsWith('/feed?q=') || tab.includes('&q='));
    if (feed) memory.feedTo = tab;
    let pending = memory.positions.get(tab);
    let transient = false;
    let frame = 0;
    const isTransient = () => Boolean(content.querySelector('[data-tab-scroll-transient]'));
    const isLoading = () => Boolean(content.querySelector('.load-frame, [data-tab-scroll-ready="false"]'));
    const save = () => {
      if (pending || isTransient() || isLoading()) return;
      const top = Math.max(0, window.scrollY);
      // Keep fixed views and only the most recent search position.
      if (search && !memory.positions.has(tab)) {
        for (const key of memory.positions.keys()) {
          if (key.startsWith('/feed?q=') || key.startsWith('/feed?view=') && key.includes('&q=')) memory.positions.delete(key);
        }
      }
      memory.positions.set(tab, { top, anchor: feed && top > 0 ? firstVisiblePost(content) : undefined });
    };
    const restore = () => {
      const inForm = isTransient();
      if (inForm !== transient) {
        transient = inForm;
        if (inForm) window.scrollTo({ top: 0, behavior: 'instant' });
        else pending = memory.positions.get(tab);
      }
      if (inForm || isLoading() || !pending) return;
      const anchor = pending.anchor;
      const post = anchor && content.querySelector(`[data-feed-post="${CSS.escape(anchor.id)}"]`);
      const top = post && anchor ? window.scrollY + post.getBoundingClientRect().top - anchor.offset : pending.top;
      pending = undefined;
      window.scrollTo({ top, behavior: 'instant' });
      save();
    };
    const observer = new MutationObserver(() => {
      if (pending || path === '/calendar') restore();
      if (!pending && path !== '/calendar') observer.disconnect();
    });
    restore();
    if (pending || path === '/calendar') {
      observer.observe(content, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-tab-scroll-ready', 'data-tab-scroll-transient'] });
    }

    const cancel = () => { pending = undefined; };
    let touchStart: Touch | undefined;
    const startTouch = (event: TouchEvent) => { touchStart = pending && event.touches.length === 1 ? event.touches[0] : undefined; };
    const moveTouch = (event: TouchEvent) => {
      const point = event.touches[0];
      if (!pending || event.defaultPrevented || !touchStart || point?.identifier !== touchStart.identifier) return;
      if (swipeAxis(point.clientX - touchStart.clientX, point.clientY - touchStart.clientY) === 'vertical') cancel();
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable)) return;
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) cancel();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; save(); });
    };
    capture.current = save;
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', save);
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', startTouch, { passive: true });
    window.addEventListener('touchmove', moveTouch, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      capture.current = undefined;
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', save);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', startTouch);
      window.removeEventListener('touchmove', moveTouch);
      window.removeEventListener('keydown', onKey);
    };
  }, [memory, tab, path, root]);

  return capture;
}
