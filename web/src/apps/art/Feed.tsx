import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { useArtAction, useArtPages, useArtQuery } from './api';
import { ArtImage, ArtistLink, Dialog, Empty, ErrorMessage, FollowButton, More, SensitiveToggle } from './components';
import { artPath, type Page, type Person, type Post, type Profile } from './model';
import { ArtComments } from './ArtComments';
import { ShareButton } from '@/core/social/ShareButton';
import { ArtworkViewer } from './ArtworkViewer';
import { ReportButton } from '@/core/moderation/ReportButton';
import { PostReminderButton } from '@/core/today/PostReminder';
import { useArtLabels } from './labels';
import { useTabMemory, type Position } from '@/app/tabMemory';

function ArtworkActions({ post, contest, ended = false, detailed = false }: { post: Post; contest?: string; ended?: boolean; detailed?: boolean }) {
  const t = useT();
  const { me } = useSession();
  const action = useArtAction();
  const commentsPath = `${artPath}/post/${post.id}#art-comments`;
  return <>
    <div className="art-post-actions">
      <button type="button" className={post.liked ? 'selected' : ''} aria-label={t('artLike')} aria-pressed={post.liked}
        disabled={action.isPending} onClick={() => action.mutate({ path: `/posts/${post.id}/like`, body: { enabled: !post.liked } })}><Icon name="favorite" filled={post.liked} />{post.likes}</button>
      <Link to={commentsPath} aria-label={t('artComments')}><Icon name="chat_bubble" />{post.comments}</Link>
      <ShareButton payload={`art_post_${post.id}`} shares={post.shares ?? 0} iconSize={22} className="motion-tap tabular-nums focus-visible:ring-2 focus-visible:ring-accent" />
      {detailed && me && <PostReminderButton source="art" postId={post.id} className="motion-tap focus-visible:ring-2 focus-visible:ring-accent" />}
      {contest && <button type="button" disabled={ended || action.isPending || post.author.id === me?.id}
        className={post.voted ? 'selected' : ''} aria-pressed={post.voted} onClick={() => action.mutate({ path: `/contests/${contest}/vote`, body: { post: post.id } })}>
        <Icon name="star" filled={post.voted} />{post.votes} {t(post.voted ? 'artVoted' : 'artVote')}</button>}
      <button type="button" className={`art-save ${post.saved ? 'selected' : ''}`} aria-label={t(post.saved ? 'artUnsave' : 'artSave')}
        aria-pressed={post.saved} disabled={action.isPending} onClick={() => action.mutate({ path: `/posts/${post.id}/save`, body: { enabled: !post.saved } })}>
        <Icon name="bookmark" filled={post.saved} /></button>
    </div>
    <ErrorMessage error={action.error} />
  </>;
}

function FeedArtwork({ post }: { post: Post }) {
  const t = useT();
  const title = post.title || t('artUntitled');
  const path = `${artPath}/post/${post.id}`;
  const cover = post.pictures[0];
  const ratio = cover?.width && cover.height ? Math.min(1.65, Math.max(.82, cover.width / cover.height)) : 1.25;
  return <article className="art-feed-card" data-art-feed-card={post.id} aria-label={title}>
    <Link className="art-feed-cover" to={path} aria-label={`${t('postOpen')} · ${title}`}
      style={{ '--art-cover-ratio': ratio } as CSSProperties}>
      <ArtImage id={post.nsfw ? undefined : cover?.id} alt={title} spoiler={post.nsfw ? 'badge' : undefined} />
      {post.pictures.length > 1 && <span className="art-feed-frames" aria-label={t('artHasSketch')}>
        <Icon name="collections" size={17} />{post.pictures.length}
      </span>}
    </Link>
    <div className="art-feed-copy">
      <ArtistLink person={post.author} />
      {post.title && <h2><Link to={path}>{post.title}</Link></h2>}
      {post.caption && <p className="art-feed-caption">{post.caption}</p>}
      <ArtworkActions post={post} />
    </div>
  </article>;
}

export function Artwork({ post, contest, ended = false, detailed = false, initialFrame = 0 }: { post: Post; contest?: string; ended?: boolean; detailed?: boolean; initialFrame?: number }) {
  const t = useT(); const local = useArtLabels(); const { me } = useSession(); const track = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState(initialFrame); const [zoom, setZoom] = useState(false); const [manage, setManage] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const concealed = post.nsfw && !revealed;
  const title = post.title || t('artUntitled');
  const path = `${artPath}/post/${post.id}`;
  const commentsPath = `${path}#art-comments`;
  const selectedPicture = post.pictures[frame];
  useEffect(() => {
    if (track.current) track.current.scrollLeft = initialFrame * track.current.clientWidth;
  }, [initialFrame]);
  function show(index: number) { track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }
  return <article className={`art-post ${detailed ? 'detailed' : ''}`} aria-label={title}>
    <div className="art-post-head"><ArtistLink person={post.author} />{post.author.id !== me?.id ? <><FollowButton person={post.author} />{detailed && <ReportButton kind="art_post" targetId={post.id} targetName={title} compact />}</> : <button type="button" className="art-icon" aria-label={t('artEdit')} onClick={() => setManage(true)}><Icon name="edit" /></button>}</div>
    <div className="art-viewer">
      <div className="art-frames" ref={track} onScroll={event => setFrame(Math.max(0, Math.min(post.pictures.length - 1, Math.round(event.currentTarget.scrollLeft / Math.max(1, event.currentTarget.clientWidth)))))}>
        {post.pictures.map((picture, index) => {
          const className = `art-frame${concealed ? ' art-frame-spoiler' : ''}`;
          const image = <ArtImage id={picture.id} alt={index === 0 ? title : `${title} · ${t('artProcess')} ${index}`} spoiler={concealed ? detailed ? 'tap' : 'badge' : undefined} />;
          const label = `${title}, ${index + 1}/${post.pictures.length}`;
          return detailed ? <button type="button" key={picture.id} className={className}
            aria-label={`${t(concealed ? 'artRevealSensitive' : 'artZoom')}: ${label}`}
            onClick={() => {
              setFrame(index);
              if (concealed) setRevealed(true);
              else setZoom(true);
            }}>{image}</button>
            : <Link key={picture.id} className={className} to={`${path}?frame=${index + 1}`} aria-label={`${t('postOpen')}: ${label}`}>{image}</Link>;
        })}
      </div>
      {(post.pictures.length > 1 || post.feedback_question || (post.nsfw && revealed)) && <div className="art-viewer-badges">
        {post.nsfw && revealed && <button type="button" className="art-sketch" title={t('artHideSensitive')} aria-label={t('artHideSensitive')} onClick={() => { setRevealed(false); setComparing(false); }}><Icon name="visibility_off" size={18} /></button>}
        {post.pictures.length > 1 && <button type="button" className="art-sketch" title={t('artHasSketch')} aria-label={t('artHasSketch')} onClick={() => show(frame === 0 ? 1 : 0)}>✏️</button>}
        {post.pictures.length > 1 && !concealed && <button type="button" className="art-sketch art-compare-trigger"
          title={local('compareWithSketch')} aria-label={local('compareWithSketch')}
          onClick={() => { setZoom(false); setComparing(true); }}><Icon name="compare_arrows" size={20} /></button>}
        {post.feedback_question && <Link to={commentsPath} className="art-sketch" title={t('artWantsFeedback')} aria-label={t('artWantsFeedback')}>💬</Link>}
      </div>}
      {post.pictures.length > 1 && <>
        <div className="art-dots">{post.pictures.map((p, index) => <button type="button" key={p.id} aria-label={`${index === 0 ? t('artFinished') : t('artProcess')} ${index + 1}`} aria-current={index === frame ? 'step' : undefined} onClick={() => show(index)}><span className={index === frame ? 'active' : ''} /></button>)}</div>
      </>}
    </div>
    <div className="art-post-info"><div className="art-post-title">{post.title && <h2>{detailed ? title : <Link to={path}>{title}</Link>}</h2>}<span>{frame + 1}/{post.pictures.length}</span></div>
      {post.caption && (detailed ? <p className="art-caption">{post.caption}</p> : <Link to={`${artPath}/post/${post.id}`} className="art-caption">{post.caption}</Link>)}
      <div className="art-tags">{post.tags.map(tag => <Link key={tag} to={`${artPath}?tag=${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div>
      <ArtworkActions post={post} contest={contest} ended={ended} detailed={detailed} />
    </div>
    {manage && <Manage post={post} close={() => setManage(false)} onSensitiveChange={() => { setRevealed(false); setZoom(false); setComparing(false); }} />}
    {zoom && !concealed && selectedPicture && <ArtworkViewer key={selectedPicture.id} picture={selectedPicture} title={title} close={() => setZoom(false)} />}
    {comparing && !concealed && post.pictures[0] && <ArtworkViewer picture={post.pictures[0]} pictures={post.pictures} title={title} close={() => setComparing(false)} />}
  </article>;
}

function Manage({ post, close, onSensitiveChange }: { post: Post; close: () => void; onSensitiveChange: () => void }) {
  const t = useT(); const navigate = useNavigate(); const { me } = useSession(); const profile = useArtQuery<Profile>(`/profiles/${me!.id}`); const action = useArtAction();
  return <Dialog title={post.title || t('artUntitled')} onClose={close}><ErrorMessage error={action.error || profile.error} />
    <label>{t('artMove')}<select disabled={action.isPending} value={post.section} onChange={e => action.mutate({ path: `/posts/${post.id}`, method: 'PATCH', body: { section: e.target.value } })}><option value="">{t('artNoSection')}</option>{profile.data?.settings.sections.map(section => <option key={section.id} value={section.id}>{section.name}</option>)}</select></label>
    <SensitiveToggle checked={post.nsfw ?? false} disabled={action.isPending} onChange={nsfw => { onSensitiveChange(); action.mutate({ path: `/posts/${post.id}`, method: 'PATCH', body: { nsfw } }); }} />
    <button type="button" className="art-button art-danger" disabled={action.isPending} onClick={() => { if (window.confirm(t('artDeleteConfirm'))) action.mutate({ path: `/posts/${post.id}`, method: 'DELETE' }, { onSuccess: () => { close(); navigate(`${artPath}/gallery/${me!.id}`); } }); }}>{t('artDelete')}</button>
  </Dialog>;
}

export function ArtFeed() {
  const t = useT(); const [params, setParams] = useSearchParams(); const mode = params.get('mode') ?? 'all'; const tag = params.get('tag') ?? ''; const query = params.get('q') ?? '';
  const [search, setSearch] = useState(query); const data = useArtPages<Post>(`/feed?mode=${encodeURIComponent(mode)}&tag=${encodeURIComponent(tag)}&q=${encodeURIComponent(query)}`);
  const end = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const memory = useTabMemory();
  const historyKey = location.key;
  const to = artPath + location.search;
  const interrupted = useRef('');
  const restored = useRef('');
  const waitingForScroll = useRef(false);
  const capture = useRef<() => void>(undefined);
  const people = useArtQuery<Page<Person>>(`/people?q=${encodeURIComponent(query)}`, !!query);
  const items = data.data?.pages.flatMap(page => page.items) ?? [];
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!memory || !node) return;
    memory.artFeed ??= { to, history: new Map() };
    const saved = memory.artFeed;
    const previous = saved.history.get(historyKey) ?? (location.state?.restoreArtFeed && saved.to === to ? saved.last : undefined);
    saved.to = to;
    if (previous) saved.last = previous;
    else saved.last = undefined;
    if (!data.isSuccess) return;
    const bounds = node.getBoundingClientRect();
    if (restored.current !== historyKey && interrupted.current !== historyKey) {
      const anchor = previous?.anchor;
      const card = anchor && node.querySelector(`[data-art-feed-card="${CSS.escape(anchor.id)}"]`);
      waitingForScroll.current = Boolean(anchor && !card);
      node.scrollTop = card && anchor ? node.scrollTop + card.getBoundingClientRect().top - bounds.top - anchor.offset : previous?.top ?? 0;
    }
    restored.current = historyKey;
    const save = () => {
      const view = node.getBoundingClientRect();
      const first = Array.from(node.querySelectorAll<HTMLElement>('[data-art-feed-card]')).find(card => {
        const box = card.getBoundingClientRect();
        return box.bottom > view.top && box.top < view.bottom;
      });
      const position: Position = { top: node.scrollTop, anchor: first?.dataset.artFeedCard
        ? { id: first.dataset.artFeedCard, offset: first.getBoundingClientRect().top - view.top } : undefined };
      saved.history.delete(historyKey);
      saved.history.set(historyKey, position);
      if (saved.history.size > 24) saved.history.delete(saved.history.keys().next().value!);
      saved.last = position;
    };
    capture.current = save;
    save();
    let frame = 0;
    const scroll = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; save(); });
    };
    node.addEventListener('scroll', scroll, { passive: true });
    return () => {
      node.removeEventListener('scroll', scroll);
      cancelAnimationFrame(frame);
      capture.current = undefined;
    };
  }, [data.isSuccess, historyKey, location.state, memory, to]);
  useEffect(() => setSearch(tag ? `#${tag}` : query), [query, tag]);
  useEffect(() => {
    if (!end.current || !data.hasNextPage || data.isFetchingNextPage || data.isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => { if (entries[0]?.isIntersecting && !waitingForScroll.current) void data.fetchNextPage(); },
      { root: scroller.current, rootMargin: '350px' });
    observer.observe(end.current); return () => observer.disconnect();
  }, [data.hasNextPage, data.isFetchingNextPage, data.isFetchNextPageError, data.fetchNextPage]);
  const continueScrolling = () => {
    interrupted.current = historyKey;
    waitingForScroll.current = false;
  };
  const kind = mode === 'following' ? 'Following' : mode === 'saved' ? 'Saved' : '';
  return <>
    <div className="art-feed-tools">
      <div className="art-tabs" role="group" aria-label={t('artFeed')}>
        {([['all', 'artAll'], ['following', 'artFollowing'], ['saved', 'artSaved']] as const).map(([value, label]) => (
          <button type="button" key={value} aria-pressed={value === mode} onClick={() => setParams({ mode: value })}>
            {t(label)}
          </button>
        ))}
      </div>
      <form className="art-search" onSubmit={event => { event.preventDefault(); const value = search.trim(); setParams(value.startsWith('#') ? { mode, tag: value.slice(1) } : { mode, q: value }); }}><Icon name="search" /><label className="sr-only" htmlFor="art-search">{t('artSearch')}</label><input id="art-search" type="search" placeholder={t('artSearch')} maxLength={80} value={search} onChange={e => setSearch(e.target.value)} /><button type="submit" className="art-icon" aria-label={t('artSearch')}><Icon name="arrow_forward" /></button></form>
      {(tag || query) && <div className="art-filter"><span>{tag ? `#${tag}` : query}</span><button type="button" aria-label={t('artReset')} onClick={() => setParams({ mode })}><Icon name="close" size={18} /></button></div>}
      {!!people.data?.items.length && <div className="art-search-artists" aria-label={t('artArtists')}>{people.data.items.map(person => <ArtistLink key={person.id} person={person} />)}</div>}
    </div>
    <div className="art-feed-scroll" ref={scroller} key={historyKey} tabIndex={0} aria-label={t('artFeed')}
      onClickCapture={() => capture.current?.()}
      onWheel={continueScrolling} onTouchMove={continueScrolling} onKeyDown={continueScrolling}>
      <ErrorMessage error={data.error} />{data.error && <button type="button" className="art-button" onClick={() => void data.refetch()}>{t('artRetry')}</button>}
      {data.isPending && <div className="art-feed-grid" role="status" aria-label={t('artLoading')}>
        {[0, 1, 2].map(index => <div key={index} className="art-feed-placeholder" />)}
      </div>}
      {!data.isPending && !data.error && items.length === 0 && <Empty icon={mode === 'saved' ? 'bookmark' : 'palette'} title={tag || query ? t('artNoResults') : t(kind === 'Following' ? 'artFollowingEmpty' : kind === 'Saved' ? 'artSavedEmpty' : 'artEmpty')} hint={tag || query ? undefined : t(kind === 'Following' ? 'artFollowingHint' : kind === 'Saved' ? 'artSavedHint' : 'artEmptyHint')}><Link className="art-button" to={kind ? artPath : `${artPath}/new`}>{t(kind ? 'artAll' : 'artNew')}</Link></Empty>}
      {items.length > 0 && <div className="art-feed-grid">{items.map(post => <FeedArtwork key={post.id} post={post} />)}</div>}
      <div ref={end} className="art-feed-end" />
      <More hasMore={data.hasNextPage} busy={data.isFetchingNextPage} load={() => void data.fetchNextPage()} />
    </div>
  </>;
}
export function ArtPostPage() {
  const { id } = useParams(); const data = useArtQuery<Post>(`/posts/${id}`); const t = useT();
  const { hash } = useLocation();
  const [params] = useSearchParams();
  const postId = data.data?.id;
  const frame = Number(params.get('frame'));
  const start = Number.isInteger(frame) && frame > 0 && frame <= (data.data?.pictures.length ?? 0) ? frame - 1 : 0;
  useEffect(() => {
    if (postId && hash === '#art-comments') document.getElementById('art-comments')?.scrollIntoView();
  }, [postId, hash]);
  return <div className="art-single"><ErrorMessage error={data.error} />{data.isPending && <p role="status">{t('artLoading')}</p>}{data.data && <div className="art-detail-layout">
    <div className="art-detail-work">
      <Artwork key={data.data.id} post={data.data} detailed initialFrame={start} />
    </div>
    <ArtComments key={data.data.id} post={data.data} />
  </div>}</div>;
}
