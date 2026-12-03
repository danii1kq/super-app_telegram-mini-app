import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useFeed, type FeedMode } from './api';
import { PostCard } from './PostCard';
import { AppHeader, Banner, EmptyState, Icon, PostSkeleton, PrimaryButton, Screen, Segmented } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import { useSession } from '@/app/session';

const CommentSearchResults = lazy(() => import('./CommentSearchResults'));

/**
 * The feed.
 *
 * Composing lives behind the floating button, not in a card on top: the first
 * screen belongs to posts. The button sits above the tab bar, and its offset
 * comes from --tabbar-space, so a taller bar or a bigger safe area never covers
 * the last card.
 */
export function FeedPage() {
  const t = useT();
  const navigate = useNavigate();
  const { status, me } = useSession();
  const ready = status === 'ready';
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const mode: FeedMode = view === 'saved' || view === 'friends' ? view : '';
  const input = params.get('q') ?? '';
  const query = input.trim();
  const searchComments = Boolean(query) && params.get('search') === 'comments';
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const validQuery = !query || /[\p{L}\p{N}]{3}/u.test(query) && [...query].length <= 120;
  const showResults = validQuery && (!query || query === settled);
  const showPosts = showResults && !searchComments;
  const feed = useFeed(ready && showPosts, mode, query ? settled : '');

  function changeParam(name: string, value: string) {
    // Browser history updates before React commits a tab or search change.
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    if (name === 'q' && !value.trim()) next.delete('search');
    setParams(next, { replace: name === 'q' });
  }

  return (<>
    <Screen header={<AppHeader title="SruNal" leadingIcon="dynamic_feed" />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')}>{t('feedOutside')}</Banner></div> : null}

      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3 pt-3 md:gap-4 md:pt-5">
        {ready && <Segmented options={[{ value: '', label: t('feedAll') }, { value: 'friends', label: t('feedFriends') }, { value: 'saved', label: t('artSaved') }]}
          value={mode} onChange={next => changeParam('view', next)} />}
        {ready && mode === 'saved' && <Link to="/profile/collections"
          className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-body-strong text-accent focus-visible:ring-2 focus-visible:ring-accent">
          <Icon name="collections" size={19} />
          <span className="flex-1">{t('collectionsTitle')}</span>
          <Icon name="chevron_right" size={18} />
        </Link>}
        {ready ? <div role="search" className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface pl-3 focus-within:border-accent">
          <span className="text-ink-2"><Icon name="search" size={20} /></span>
          <input type="search" aria-label={t(searchComments ? 'feedCommentSearch' : 'feedSearch')} placeholder={t(searchComments ? 'feedCommentSearch' : 'feedSearch')} value={input}
            onChange={(event) => changeParam('q', [...event.target.value].slice(0, 120).join(''))}
            className="min-w-0 flex-1 bg-transparent py-2.5 pr-2 text-body text-ink outline-none placeholder:text-hint [&::-webkit-search-cancel-button]:hidden" />
          {input ? <button type="button" aria-label={t('feedSearchClear')} onClick={() => changeParam('q', '')}
            className="grid size-11 shrink-0 place-items-center text-ink-2 focus-visible:text-accent"><Icon name="close" size={18} /></button> : null}
        </div> : null}
        {ready && query ? <Segmented options={[{ value: '', label: t('feedSearchPosts') }, { value: 'comments', label: t('commentsTitle') }]}
          value={searchComments ? 'comments' : ''} onChange={next => changeParam('search', next)} /> : null}
        {ready && !validQuery ? <p className="px-1 text-body-secondary text-ink-2">{t('feedSearchMinimum')}</p> : null}
        {me && ready && showResults && searchComments ? <Suspense fallback={<PostSkeleton />}>
          <CommentSearchResults mode={mode} query={query} userId={me.id} />
        </Suspense> : null}
        {showPosts && feed.isLoading ? <><PostSkeleton /><PostSkeleton /></> : null}
        {showPosts && feed.isError && !feed.isFetchNextPageError ? (
          <Banner tone="danger" icon="error" title={t('error')} action={
            <button type="button" onClick={() => void feed.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>
          }>{t('retryConnection')}</Banner>
        ) : null}
        {ready && showPosts && feed.data?.length === 0 ? (
          <div className="rounded-[22px] border border-line/70 bg-surface">
            <EmptyState icon={query ? 'search' : mode === 'saved' ? 'bookmark' : 'dynamic_feed'} title={t(query ? 'feedSearchEmpty' : 'empty')}
              text={query ? undefined : t(mode === 'saved' ? 'feedSavedEmpty' : mode === 'friends' ? 'feedFriendsEmpty' : 'feedEmpty')} />
          </div>
        ) : null}
        {showPosts ? feed.data?.map((post) => <PostCard key={post.id} post={post} />) : null}
        {showPosts && feed.isFetchNextPageError ? <p role="alert" className="text-body-secondary text-danger">{t('retryConnection')}</p> : null}
        {showPosts && feed.hasNextPage ? <PrimaryButton full onClick={() => void feed.fetchNextPage()}
          disabled={feed.isFetching} progress={feed.isFetchingNextPage}>{feed.isFetchNextPageError ? t('retry') : t('loadMore')}</PrimaryButton> : null}
      </div>
    </Screen>

      {ready && mode !== 'saved' ? (
        <button
          type="button"
          onClick={() => navigate('/feed/new')}
          aria-label={t('createPost')}
          className="motion-tap fixed z-40 grid size-12 place-items-center rounded-2xl bg-btn text-btn-text shadow-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          style={{
            bottom: 'calc(var(--tabbar-space) + 1rem)',
            right: 'max(1rem, calc((100% - var(--rail-space) - 680px) / 2))',
          }}
        >
          <Icon name="add" size={25} />
        </button>
      ) : null}
  </>);
}
