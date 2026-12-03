import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import type { FeedMode } from './api';
import { api, ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { Banner, Card, EmptyState, PostSkeleton, SecondaryButton } from '@/shared/ui';

interface CommentSearchPage {
  items: {
    comment_id: string;
    post_id: string;
    author_name: string;
    created_at: string;
    snippet: { before: string; match: string; after: string };
  }[];
  next_before: string | null;
}

let returnPosition: { key: string; userId: string; commentId: string; offset: number; scrollY: number } | undefined;

export default function CommentSearchResults({ mode, query, userId }: { mode: FeedMode; query: string; userId: string }) {
  const { lang, t } = useI18n();
  const { key } = useLocation();
  const navigation = useNavigationType();
  const restore = navigation === 'POP' && returnPosition?.key === key && returnPosition.userId === userId ? returnPosition : undefined;
  const results = useInfiniteQuery({
    queryKey: ['social', 'comment-search', userId, mode, query],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ q: query, mode, before: pageParam });
      return api<CommentSearchPage>(`/feed/comments/search?${params}`, { signal });
    },
    getNextPageParam: page => page.next_before ?? undefined,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const waitingForReturn = Boolean(restore) && !results.isFetchedAfterMount && results.isFetching;
  useEffect(() => {
    if (!restore || waitingForReturn || !results.data || results.isError) return;
    const frame = requestAnimationFrame(() => {
      const link = document.getElementById(`comment-search-${restore.commentId}`);
      link?.focus({ preventScroll: true });
      window.scrollTo(0, link ? window.scrollY + link.getBoundingClientRect().top - restore.offset : restore.scrollY);
      if (returnPosition === restore) returnPosition = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [restore, waitingForReturn, results.data, results.isError]);
  if (results.isPending || waitingForReturn) return <PostSkeleton />;
  const error = results.error instanceof ApiError && results.error.retryAt ? results.error.message : t('retryConnection');
  if (results.isError && !results.isFetchNextPageError) {
    return <Banner tone="danger" icon="error" title={t('error')}
      action={<button type="button" onClick={() => void results.refetch()}>{t('retry')}</button>}>{error}</Banner>;
  }
  const items = results.data?.pages.flatMap(page => page.items) ?? [];
  if (!items.length) return <EmptyState icon="search" title={t('feedCommentSearchEmpty')} />;

  return <>
    <ul className="flex flex-col gap-2">
      {items.map(item => <li key={item.comment_id}>
        <Card>
          <Link id={`comment-search-${item.comment_id}`} to={`/posts/${item.post_id}?comment=${item.comment_id}`}
            state={{ fromCommentSearch: true }}
            onClick={event => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              returnPosition = {
                key, userId, commentId: item.comment_id, offset: event.currentTarget.getBoundingClientRect().top,
                scrollY: window.scrollY,
              };
            }}
            className="block rounded-xl px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-body-strong text-ink [overflow-wrap:anywhere]">{item.author_name}</span>
              <time className="text-caption text-ink-2" dateTime={item.created_at}>{formatDateTime(item.created_at, lang)}</time>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-body text-ink [overflow-wrap:anywhere]">
              {item.snippet.before}<mark className="rounded-sm bg-accent-soft text-ink">{item.snippet.match}</mark>{item.snippet.after}
            </p>
          </Link>
        </Card>
      </li>)}
    </ul>
    {results.isFetchNextPageError ? <p role="alert" className="text-body-secondary text-danger">{error}</p> : null}
    {results.hasNextPage ? <SecondaryButton full disabled={results.isFetching} onClick={() => void results.fetchNextPage()}>
      {t(results.isFetchNextPageError ? 'retry' : 'loadMore')}
    </SecondaryButton> : null}
  </>;
}
