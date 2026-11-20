import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { openLink } from '@/shared/telegram/sdk';
import { useArtPages, useArtQuery } from './api';
import { ShareButton } from '@/core/social/ShareButton';
import { ReportButton } from '@/core/moderation/ReportButton';
import { ArtImage, ArtistAvatar, ArtistLink, Dialog, Empty, ErrorMessage, FollowButton, More } from './components';
import { artPath, buttonText, editableSettings, type Person, type Post, type Profile } from './model';

export function ArtTile({ post, title = true }: { post: Post; title?: boolean }) {
  const t = useT();
  const cover = post.pictures[0];
  const name = post.title || t('artUntitled');
  const label = [name, post.nsfw && 'NSFW', post.pictures.length > 1 && t('artHasSketch')].filter(Boolean).join(' · ');
  return <Link to={`${artPath}/post/${post.id}`} className="art-tile" aria-label={label}>
    <div className="art-tile-image" style={cover ? { '--tile-ratio': Math.max(.5, Math.min(2.2, cover.width / cover.height)) } as CSSProperties : undefined}>
      <ArtImage id={cover?.id} spoiler={post.nsfw ? 'badge' : undefined} />
      {post.pictures.length > 1 && <span className="art-tile-sketch" aria-hidden="true">✏️</span>}
    </div>
    {title && post.title && <strong>{post.title}</strong>}
  </Link>;
}
function Featured({ id, loaded, coverOnly = false }: { id: string; loaded: Post[]; coverOnly?: boolean }) {
  const known = loaded.find(post => post.id === id); const data = useArtQuery<Post>(`/posts/${id}`, !known && !!id);
  const post = known ?? data.data; return post ? coverOnly ? <ArtImage id={post.pictures[0]?.id} spoiler={post.nsfw ? 'badge' : undefined} /> : <ArtTile post={post} /> : null;
}
export function ProfileGallery({ profile, posts, own = false, preview = false, section = '', onSection, footer }: { profile: Profile; posts: Post[]; own?: boolean; preview?: boolean; section?: string; onSection?: (section: string) => void; footer?: ReactNode }) {
  const t = useT();
  const [people, setPeople] = useState<'followers' | 'following' | null>(null);
  const p = editableSettings(profile.settings);
  const theme = p.theme;
  const selected = p.sections.find(item => item.id === section);
  const fonts = { sans: 'inherit', serif: 'Georgia, serif', mono: 'ui-monospace, monospace' };
  const blocks: Record<string, ReactNode> = {
    bio: (p.bio || p.tags.length > 0) && <section className="art-profile-bio"><h2>{t('artAbout')}</h2>{p.bio && <p>{p.bio}</p>}<div className="art-tags">{p.tags.map(tag => <Link key={tag} to={`${artPath}?tag=${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div></section>,
    pinned: p.pinned && <section className="art-profile-pinned"><h2>{t('artPinned')}</h2><Featured id={p.pinned} loaded={posts} /></section>,
    categories: p.sections.length > 0 && <section><h2>{t('artCategories')}</h2>
      <div className="art-section-cards">{p.sections.map(c => <button key={c.id} type="button" className="art-section-card"
        aria-pressed={section === c.id} onClick={() => onSection?.(section === c.id ? '' : c.id)}>
        {c.cover && <Featured id={c.cover} loaded={posts} coverOnly />}
        <span><strong>{c.name}</strong>{c.description && <small>{c.description}</small>}</span>
      </button>)}</div>
    </section>,
    gallery: <section><div className="art-section-heading"><h2>{selected?.name || t('artWorks')}</h2>{selected && <button type="button" className="art-link" onClick={() => onSection?.('')}>{t('artReset')}</button>}</div>
      {selected?.description && <p className="art-section-description">{selected.description}</p>}
      <div className={`art-gallery-grid ${theme.layout}`}>{posts.map(post => <ArtTile key={post.id} post={post} title={!theme.hide_titles} />)}</div>
      {posts.length === 0 && <Empty title={t('artEmpty')} hint={own && !selected ? t('artEmptyHint') : undefined}>{own && !preview && <Link className="art-button" to={`${artPath}/new`}>{t('artNew')}</Link>}</Empty>}{footer}
    </section>,
    links: p.links.some(link => link.label && link.url.startsWith('https://')) && <section>
      <h2>{t('artLinks')}</h2>
      <div className="art-profile-links">{p.links.map((link, index) => link.label && link.url.startsWith('https://') &&
        <button key={index} type="button" className="art-button art-secondary" onClick={() => openLink(link.url)}>
          <Icon name="link" size={18} /><span>{link.label}</span><Icon name="north_east" size={14} />
        </button>)}</div>
    </section>,
  };
  const appearance = {
    '--gallery-bg': theme.background, '--gallery-text': theme.text, '--gallery-accent': theme.accent,
    '--gallery-button-text': buttonText(theme.accent), '--gallery-radius': `${theme.radius}px`,
    '--gallery-gap': `${theme.gap}px`, '--gallery-wallpaper': theme.background_opacity / 100,
    '--gallery-banner-position': `${theme.banner_x}% ${theme.banner_y}%`, '--gallery-banner-fit': theme.banner_fit,
    fontFamily: fonts[theme.font],
  } as CSSProperties;
  return <div className={`art-profile ${theme.border ? 'with-borders' : ''}`} style={appearance}
    data-header={theme.header} data-avatar={theme.avatar_shape} data-pattern={theme.pattern}>
    {p.background_image && theme.background_opacity > 0 && <ArtImage id={p.background_image} className="art-profile-background" />}
    <div className="art-profile-content">
      <div className={`art-banner ${p.banner ? '' : 'art-banner-empty'}`}>{p.banner && <ArtImage id={p.banner} alt={`${p.name} · ${t('artBanner')}`} />}</div>
      <div className="art-profile-intro">
        <div className="art-profile-identity">
          <ArtistAvatar person={{ name: p.name, avatar: p.avatar }} />
          <div className="art-profile-details">
            <div className="art-profile-name">
              <h1>{p.name}</h1>
              {!own && !preview && <div className="art-profile-report">
                <ReportButton kind="art_profile" targetId={profile.id} targetName={p.name} compact />
              </div>}
            </div>
            {p.tagline && <p className="art-profile-tagline">{p.tagline}</p>}
            {p.status && <span className="art-profile-status">{t(p.status === 'commissions' ? 'artCommissions' : p.status === 'collab' ? 'artCollab' : 'artPersonal')}</span>}
          </div>
        </div>
        <div className="art-profile-stats"><span><strong>{profile.posts}</strong>{t('artWorks')}</span><button type="button" onClick={() => !preview && setPeople('followers')}><strong>{profile.followers}</strong>{t('artFollowers')}</button><button type="button" onClick={() => !preview && setPeople('following')}><strong>{profile.following}</strong>{t('artFollowing')}</button></div>
        {!preview && <div className="art-profile-buttons">
          {own ? <>
            <Link to={`${artPath}/edit`} className="art-button">{t('artEdit')}</Link>
            <Link to={`${artPath}?mode=saved`} className="art-button art-secondary">{t('artSaved')}</Link>
          </> : <>
            <FollowButton person={{ id: profile.id, name: p.name, avatar: p.avatar, following: profile.followed }} />
            {p.status === 'commissions' && /^[a-zA-Z0-9_]{5,32}$/.test(profile.username) && <button type="button" className="art-button art-secondary" onClick={() => openLink(`https://t.me/${profile.username}`)}>{t('artContact')}</button>}
          </>}
          <ShareButton payload={`art_gallery_${profile.id}`} withLabel className="art-button art-secondary" />
        </div>}
      </div>
      <div className="art-profile-blocks">{p.blocks.filter(block => !p.hidden_blocks.includes(block) && !!blocks[block]).map(block => <div key={block}>{blocks[block]}</div>)}</div>
    </div>
    {people && <People owner={profile.id} kind={people} close={() => setPeople(null)} />}
  </div>;
}
function People({ owner, kind, close }: { owner: string; kind: 'followers' | 'following'; close: () => void }) {
  const t = useT(); const { me } = useSession(); const data = useArtPages<Person>(`/people?owner=${owner}&kind=${kind}`); const items = data.data?.pages.flatMap(page => page.items) ?? [];
  return <Dialog title={t(kind === 'followers' ? 'artFollowers' : 'artFollowing')} onClose={close}><ErrorMessage error={data.error} />{data.isPending && <p role="status">{t('artLoading')}</p>}{!data.isPending && !items.length && <p>{t('artNoResults')}</p>}{items.map(person => <div key={person.id} className="art-person"><span onClick={close}><ArtistLink person={person} /></span>{person.id !== me?.id && <FollowButton person={person} />}</div>)}<More hasMore={data.hasNextPage} busy={data.isFetchingNextPage} load={() => void data.fetchNextPage()} /></Dialog>;
}
export function GalleryPage() {
  const { id } = useParams(); const { me } = useSession(); const [section, setSection] = useState(''); const t = useT();
  useEffect(() => setSection(''), [id]);
  const profile = useArtQuery<Profile>(`/profiles/${id}`); const posts = useArtPages<Post>(`/feed?author=${id}&section=${encodeURIComponent(section)}`);
  return <div className="art-page"><ErrorMessage error={profile.error || posts.error} />{profile.isPending && <p role="status">{t('artLoading')}</p>}{profile.data && <ProfileGallery profile={profile.data} posts={posts.data?.pages.flatMap(page => page.items) ?? []} own={id === me?.id} section={section} onSection={setSection} footer={<More hasMore={posts.hasNextPage} busy={posts.isFetchingNextPage} load={() => void posts.fetchNextPage()} />} />}</div>;
}
