import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { useArtAction, useArtPages, useArtQuery } from './api';
import { ArtImage, ArtistLink, Dialog, Empty, ErrorMessage, FollowButton, More, SensitiveToggle } from './components';
import { artPath, type Page, type Person, type Post, type Profile } from './model';
import { ArtComments } from './ArtComments';
import { ShareButton } from './ShareButton';
import { ArtworkViewer } from './ArtworkViewer';
import { ReportButton } from '@/core/moderation/ReportButton';

export function Artwork({ post, contest, ended = false, detailed = false, initialFrame = 0, discussion }: {
  post: Post; contest?: string; ended?: boolean; detailed?: boolean; initialFrame?: number;
  discussion?: { open: boolean; onClose: () => void };
}) {
  const t = useT(); const { me } = useSession(); const action = useArtAction(); const track = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState(initialFrame); const [zoom, setZoom] = useState(false); const [manage, setManage] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [frameTones, setFrameTones] = useState<Record<string, string>>({});
  const concealed = post.nsfw && !revealed;
  const title = post.title || t('artUntitled');
  const path = `${artPath}/post/${post.id}`;
  const { search } = useLocation();
  const discussionLink = {
    to: `${path}${detailed ? search : ''}#art-comments`,
    state: detailed ? { artDiscussionFromPost: true } : undefined,
  };
  const selectedPicture = post.pictures[frame];
  const tone = !concealed && selectedPicture ? frameTones[selectedPicture.id] : undefined;
  const ratio = selectedPicture && selectedPicture.width > 0 && selectedPicture.height > 0
    ? `${selectedPicture.width} / ${selectedPicture.height}` : '1';
  useEffect(() => {
    if (track.current) track.current.scrollLeft = initialFrame * track.current.clientWidth;
  }, [initialFrame]);
  function show(index: number) { track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }
  return <article className={`art-post${detailed ? ' detailed' : ''}${tone ? ' art-post-toned' : ''}`} aria-label={title}
    style={tone ? { '--artwork-tone': tone } as CSSProperties : undefined}>
    <div className="art-post-head"><ArtistLink person={post.author} />{post.author.id !== me?.id ? <><FollowButton person={post.author} />{detailed && <ReportButton kind="art_post" targetId={post.id} targetName={title} compact />}</> : <button type="button" className="art-icon" aria-label={t('artEdit')} onClick={() => setManage(true)}><Icon name="edit" /></button>}</div>
    <div className="art-viewer" style={{ '--artwork-ratio': ratio } as CSSProperties}>
      <div className="art-frames" ref={track} onScroll={event => setFrame(Math.max(0, Math.min(post.pictures.length - 1, Math.round(event.currentTarget.scrollLeft / Math.max(1, event.currentTarget.clientWidth)))))}>
        {post.pictures.map((picture, index) => {
          const className = `art-frame${concealed ? ' art-frame-spoiler' : ''}`;
          const image = <ArtImage id={picture.id} alt={index === 0 ? title : `${title} · ${t('artStage')} ${index}`}
            spoiler={concealed ? detailed ? 'tap' : 'badge' : undefined} ambient
            onTone={!concealed ? next => setFrameTones(tones => tones[picture.id] === next ? tones : { ...tones, [picture.id]: next }) : undefined} />;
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
      {((!detailed && post.pictures.length > 1) || post.feedback_question || (post.nsfw && revealed)) && <div className="art-viewer-badges">
        {post.nsfw && revealed && <button type="button" className="art-sketch" title={t('artHideSensitive')} aria-label={t('artHideSensitive')} onClick={() => setRevealed(false)}><Icon name="visibility_off" size={18} /></button>}
        {!detailed && post.pictures.length > 1 && <button type="button" className="art-sketch" title={t('artHasSketch')} aria-label={t('artHasSketch')} onClick={() => show(frame === 0 ? 1 : 0)}>✏️</button>}
        {post.feedback_question && <Link {...discussionLink} className="art-sketch" title={t('artWantsFeedback')} aria-label={t('artWantsFeedback')}>💬</Link>}
      </div>}
      {!detailed && post.pictures.length > 1 && <>
        <div className="art-dots">{post.pictures.map((p, index) => <button type="button" key={p.id} aria-label={`${index === 0 ? t('artFinished') : t('artProcess')} ${index + 1}`} aria-current={index === frame ? 'step' : undefined} onClick={() => show(index)}><span className={index === frame ? 'active' : ''} /></button>)}</div>
      </>}
    </div>
    {detailed && !concealed && post.pictures.length > 1 && <div className="art-stage-strip" role="group" aria-label={t('artProcess')}>
      {post.pictures.map((picture, index) => {
        const label = index === 0 ? t('artFinished') : `${t('artStage')} ${index}`;
        return <button key={picture.id} type="button" className="art-stage-thumb" aria-label={label}
          aria-pressed={frame === index} onClick={() => show(index)}>
          {concealed ? <span className="art-stage-locked"><Icon name="visibility_off" size={18} /></span> : <ArtImage id={picture.id} />}
          <span>{label}</span>
        </button>;
      })}
    </div>}
    <div className="art-post-info">
      {(post.title || post.pictures.length > 1) && <div className="art-post-title">
        {post.title && <h2>{detailed ? title : <Link to={path}>{title}</Link>}</h2>}
        {post.pictures.length > 1 && !(detailed && !concealed) && <span className="art-stage-count">{frame + 1}/{post.pictures.length}</span>}
      </div>}
      {post.caption && (detailed ? <p className="art-caption">{post.caption}</p> : <Link to={`${artPath}/post/${post.id}`} className="art-caption">{post.caption}</Link>)}
      {post.tags.length > 0 && <div className="art-tags">{post.tags.map(tag => <Link key={tag} to={`${artPath}?tag=${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div>}
      <div className="art-post-actions">
        <button type="button" className={post.liked ? 'selected' : ''} aria-label={t('artLike')} aria-pressed={post.liked} disabled={action.isPending} onClick={() => action.mutate({ path: `/posts/${post.id}/like`, body: { enabled: !post.liked } })}><Icon name="favorite" filled={post.liked} />{post.likes}</button>
        <Link {...discussionLink} className={detailed ? 'art-discussion-trigger' : undefined}
          aria-haspopup={detailed ? 'dialog' : undefined} aria-label={`${t('artComments')} · ${post.comments}`}>
          <Icon name="chat_bubble" size={detailed ? 19 : undefined} />{detailed && <span>{t('artComments')}</span>}{post.comments}
        </Link>
        {contest && <button type="button" disabled={ended || action.isPending || post.author.id === me?.id} className={post.voted ? 'selected' : ''} aria-pressed={post.voted} onClick={() => action.mutate({ path: `/contests/${contest}/vote`, body: { post: post.id } })}><Icon name="star" filled={post.voted} />{post.votes} {t(post.voted ? 'artVoted' : 'artVote')}</button>}
        <button type="button" className={`art-save ${post.saved ? 'selected' : ''}`} aria-label={t(post.saved ? 'artUnsave' : 'artSave')} aria-pressed={post.saved} disabled={action.isPending} onClick={() => action.mutate({ path: `/posts/${post.id}/save`, body: { enabled: !post.saved } })}><Icon name="bookmark" filled={post.saved} /></button>
      </div><ErrorMessage error={action.error} />
    </div>
    {manage && <Manage post={post} close={() => setManage(false)} onSensitiveChange={() => { setRevealed(false); setZoom(false); }} />}
    {zoom && !concealed && selectedPicture && <ArtworkViewer key={selectedPicture.id} picture={selectedPicture} title={title} close={() => setZoom(false)} />}
    {discussion && <ArtComments post={post} open={discussion.open} onClose={discussion.onClose} />}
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
  const people = useArtQuery<Page<Person>>(`/people?q=${encodeURIComponent(query)}`, !!query);
  const items = data.data?.pages.flatMap(page => page.items) ?? [];
  useEffect(() => setSearch(tag ? `#${tag}` : query), [query, tag]);
  useEffect(() => {
    if (!end.current || !data.hasNextPage || data.isFetchingNextPage || data.isFetchNextPageError || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => { if (entries[0]?.isIntersecting) void data.fetchNextPage(); }, { rootMargin: '350px' });
    observer.observe(end.current); return () => observer.disconnect();
  }, [data.hasNextPage, data.isFetchingNextPage, data.isFetchNextPageError, data.fetchNextPage]);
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
    <div className="art-feed-scroll" key={`${mode}:${tag}:${query}`} tabIndex={0} aria-label={t('artFeed')}>
      <ErrorMessage error={data.error} />{data.error && <button type="button" className="art-button" onClick={() => void data.refetch()}>{t('artRetry')}</button>}
      {data.isPending && <div className="art-feed-loading" role="status">{t('artLoading')}</div>}
      {!data.isPending && !data.error && items.length === 0 && <Empty icon={mode === 'saved' ? 'bookmark' : 'palette'} title={tag || query ? t('artNoResults') : t(kind === 'Following' ? 'artFollowingEmpty' : kind === 'Saved' ? 'artSavedEmpty' : 'artEmpty')} hint={tag || query ? undefined : t(kind === 'Following' ? 'artFollowingHint' : kind === 'Saved' ? 'artSavedHint' : 'artEmptyHint')}><Link className="art-button" to={kind ? artPath : `${artPath}/new`}>{t(kind ? 'artAll' : 'artNew')}</Link></Empty>}
      {items.map(post => <Artwork key={post.id} post={post} />)}
      <div ref={end} className="art-feed-end" />
      <More hasMore={data.hasNextPage} busy={data.isFetchingNextPage} load={() => void data.fetchNextPage()} />
    </div>
  </>;
}
export function ArtPostPage() {
  const { id } = useParams(); const data = useArtQuery<Post>(`/posts/${id}`); const t = useT();
  const { hash, pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const frame = Number(params.get('frame'));
  const start = Number.isInteger(frame) && frame > 0 && frame <= (data.data?.pictures.length ?? 0) ? frame - 1 : 0;
  const discussionOpen = hash === '#art-comments' || /^#art-comment-\d+$/.test(hash);
  function closeDiscussion() {
    if (state?.artDiscussionFromPost === true) navigate(-1);
    else navigate({ pathname, search }, { replace: true });
  }
  return <div className="art-single"><ErrorMessage error={data.error} />{data.isPending && <p role="status">{t('artLoading')}</p>}{data.data && <>
    <div className="art-single-share"><ShareButton kind="post" id={data.data.id} /></div>
    <Artwork key={data.data.id} post={data.data} detailed initialFrame={start} discussion={{ open: discussionOpen, onClose: closeDiscussion }} />
  </>}</div>;
}
