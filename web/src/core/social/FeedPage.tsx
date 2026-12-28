import { lazy, Suspense, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { WinterContext } from '@/app/winterTheme';
import { deviceStorage } from '@/shared/telegram/sdk';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';
import { feedKeys, feedOptions, useFeed, type FeedMode } from './api';
import { useTabMemory } from '@/app/tabMemory';
import { FeedPosts } from './FeedPosts';
import { AppHeader, Banner, EmptyState, Icon, PostSkeleton, PrimaryButton, Screen, Segmented } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import { useSession } from '@/app/session';

const NewPosts = lazy(() => import('./NewPosts').then(module => ({ default: module.NewPosts })));

function ReleaseGreeting({ userId }: { userId: string }) {
  const t = useT();
  const key = `srunal.greeting.2027.${userId}`;
  useDeviceKeys(key);
  const [hidden, setHidden] = useState(() => deviceStorage.get(key) === 'seen');
  if (hidden) return null;
  const dismiss = () => {
    deviceStorage.set(key, 'seen');
    setHidden(true);
  };
  return <aside className="flex items-center gap-1 rounded-2xl border border-accent/20 bg-accent-soft px-1">
    <Link to="/changelog" onClick={dismiss} className="min-w-0 flex-1 rounded-xl px-3 py-2.5 focus-visible:ring-2 focus-visible:ring-accent">
      <span className="block text-body-secondary-strong text-ink">{t('newYearWish')}</span>
      <span className="inline-flex items-center gap-1 text-caption font-semibold text-accent">
        {t('changelogTitle')} · SruNal v{__APP_VERSION__} <Icon name="chevron_right" size={16} />
      </span>
    </Link>
    <button type="button" onClick={dismiss} aria-label={t('close')}
      className="grid size-11 shrink-0 place-items-center rounded-xl text-accent focus-visible:ring-2 focus-visible:ring-accent">
      <Icon name="close" size={20} />
    </button>
  </aside>;
}

function FeedNewPosts({ mode, through }: { mode: '' | 'friends'; through: string }) {
  const memory = useTabMemory();
  const [enabled, setEnabled] = useState(() => memory?.checkedFeeds.has(mode) ?? false);
  useEffect(() => {
    memory?.checkedFeeds.add(mode);
    if (enabled) return;
    const enable = () => setEnabled(true);
    const timer = window.setTimeout(enable, 45_000);
    window.addEventListener('srunal:refresh-feed', enable);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('srunal:refresh-feed', enable);
    };
  }, [enabled, memory, mode]);
  return enabled ? <Suspense fallback={null}><NewPosts mode={mode} through={through} /></Suspense> : null;
}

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
  const cache = useQueryClient();
  const { status, me } = useSession();
  const winter = useContext(WinterContext);
  const ready = status === 'ready';
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const mode: FeedMode = view === 'saved' || view === 'friends' ? view : '';
  const input = params.get('q') ?? '';
  const query = input.trim();
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const validQuery = !query || /[\p{L}\p{N}]{3}/u.test(query) && [...query].length <= 120;
  const showResults = validQuery && (!query || query === settled);
  const feed = useFeed(ready && showResults, mode, query ? settled : '');
  const through = !query && mode !== 'saved' && feed.data
    ? cache.getQueryData(feedOptions(mode).queryKey)?.pages[0]?.through : undefined;
  useEffect(() => {
    if (!ready || !query || !showResults) return;
    cache.removeQueries({
      type: 'inactive', queryKey: feedKeys.all,
      predicate: ({ queryKey }) => queryKey.length === 4 && (queryKey[2] !== mode || queryKey[3] !== query),
    });
  }, [cache, mode, query, ready, showResults]);

  function changeParam(name: string, value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: name === 'q' });
  }

  return (<>
    {through !== undefined && mode !== 'saved' ? <FeedNewPosts key={mode + through} mode={mode} through={through} /> : null}
    <Screen header={<AppHeader title="SruNal" leadingIcon="dynamic_feed" />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')}>{t('feedOutside')}</Banner></div> : null}

      <div data-tab-scroll-ready={!validQuery || showResults && !feed.isPending}
        className="mx-auto flex w-full max-w-[680px] flex-col gap-3 pt-3 md:gap-4 md:pt-5">
        {ready && <Segmented options={[{ value: '', label: t('feedAll') }, { value: 'friends', label: t('feedFriends') }, { value: 'saved', label: t('artSaved') }]}
          value={mode} onChange={next => changeParam('view', next)} />}
        {ready ? <div role="search" className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface pl-3 focus-within:border-accent">
          <span className="text-ink-2"><Icon name="search" size={20} /></span>
          <input type="search" aria-label={t('feedSearch')} placeholder={t('feedSearch')} value={input}
            onChange={(event) => changeParam('q', [...event.target.value].slice(0, 120).join(''))}
            className="min-w-0 flex-1 bg-transparent py-2.5 pr-2 text-body text-ink outline-none placeholder:text-hint [&::-webkit-search-cancel-button]:hidden" />
          {input ? <button type="button" aria-label={t('feedSearchClear')} onClick={() => changeParam('q', '')}
            className="grid size-11 shrink-0 place-items-center text-ink-2 focus-visible:text-accent"><Icon name="close" size={18} /></button> : null}
        </div> : null}
        {ready && me && winter?.year === 2027 && winter.enabled && !mode && !input &&
          <Suspense fallback={null}><ReleaseGreeting userId={me.id} /></Suspense>}
        {ready && !validQuery ? <p className="px-1 text-body-secondary text-ink-2">{t('feedSearchMinimum')}</p> : null}
        {showResults && feed.isLoading ? <><PostSkeleton /><PostSkeleton /></> : null}
        {showResults && feed.isError && !feed.isFetchNextPageError ? (
          <Banner tone="danger" icon="error" title={t('error')} action={
            <button type="button" onClick={() => void feed.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>
          }>{t('retryConnection')}</Banner>
        ) : null}
        {ready && showResults && feed.data?.length === 0 ? (
          <div className="rounded-[22px] border border-line/70 bg-surface">
            <EmptyState icon={query ? 'search' : mode === 'saved' ? 'bookmark' : 'dynamic_feed'} title={t(query ? 'feedSearchEmpty' : 'empty')}
              text={query ? undefined : t(mode === 'saved' ? 'feedSavedEmpty' : mode === 'friends' ? 'feedFriendsEmpty' : 'feedEmpty')} />
          </div>
        ) : null}
        {showResults && feed.data ? <FeedPosts posts={feed.data} through={through} /> : null}
        {showResults && feed.isFetchNextPageError ? <p role="alert" className="text-body-secondary text-danger">{t('retryConnection')}</p> : null}
        {showResults && feed.hasNextPage ? <PrimaryButton full onClick={() => void feed.fetchNextPage()}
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
