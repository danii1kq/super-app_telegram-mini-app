import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { openLink } from '@/shared/telegram/sdk';
import { useArtPages, useArtQuery } from './api';
import { ArtImage, ArtistAvatar, ArtistLink, Dialog, Empty, ErrorMessage, FollowButton, More } from './components';
import { artPath, buttonText, type Person, type Post, type Profile } from './model';

export function ArtTile({ post, title = true }: { post: Post; title?: boolean }) {
  const t = useT(); return <Link to={`${artPath}/post/${post.id}`} className="art-tile"><div className="art-tile-image"><ArtImage id={post.pictures[0]?.id} alt={post.title} />{post.pictures.length > 1 && <span className="art-tile-sketch" aria-label={t('artHasSketch')}>✏️</span>}</div>{title && <strong>{post.title}</strong>}</Link>;
}
function Featured({ id, loaded, title = true, coverOnly = false }: { id: string; loaded: Post[]; title?: boolean; coverOnly?: boolean }) {
  const known = loaded.find(post => post.id === id); const data = useArtQuery<Post>(`/posts/${id}`, !known && !!id);
  const post = known ?? data.data; return post ? coverOnly ? <ArtImage id={post.pictures[0]?.id} /> : <ArtTile post={post} title={title} /> : null;
}
export function ProfileGallery({ profile, posts, own = false, preview = false, section = '', onSection, footer }: { profile: Profile; posts: Post[]; own?: boolean; preview?: boolean; section?: string; onSection?: (section: string) => void; footer?: ReactNode }) {
  const t = useT(); const [people, setPeople] = useState<'followers' | 'following' | null>(null); const p = profile.settings; const theme = p.theme;
  const fonts = { sans: 'inherit', serif: 'Georgia, serif', mono: 'ui-monospace, monospace' };
  const blocks: Record<string, ReactNode> = {
    bio: (p.bio || p.tags.length > 0) && <section className="art-profile-bio"><h2>{t('artAbout')}</h2>{p.bio && <p>{p.bio}</p>}<div className="art-tags">{p.tags.map(tag => <Link key={tag} to={`${artPath}?tag=${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div></section>,
    pinned: p.pinned && <section className="art-profile-pinned"><h2>{t('artPinned')}</h2><Featured id={p.pinned} loaded={posts} /></section>,
    categories: p.sections.length > 0 && <section><h2>{t('artCategories')}</h2><div className="art-section-cards">{p.sections.map(c => <div key={c.id} className={section === c.id ? 'active' : ''}>{c.cover && <Featured id={c.cover} loaded={posts} coverOnly />}<button type="button" aria-pressed={section === c.id} onClick={() => onSection?.(section === c.id ? '' : c.id)}>{c.name}</button></div>)}</div></section>,
    gallery: <section><div className="art-section-heading"><h2>{section ? p.sections.find(c => c.id === section)?.name ?? t('artWorks') : t('artWorks')}</h2>{section && <button type="button" className="art-link" onClick={() => onSection?.('')}>{t('artReset')}</button>}</div>
      <div className={`art-gallery-grid ${theme.layout === 'large' ? 'large' : ''}`}>{posts.map(post => <ArtTile key={post.id} post={post} />)}</div>
      {posts.length === 0 && <Empty title={t('artEmpty')} hint={own ? t('artEmptyHint') : undefined}>{own && !preview && <Link className="art-button" to={`${artPath}/new`}>{t('artNew')}</Link>}</Empty>}{footer}
    </section>,
  };
  return <div className={`art-profile ${theme.border ? 'with-borders' : ''}`} style={{ '--gallery-bg': theme.background, '--gallery-text': theme.text, '--gallery-accent': theme.accent, '--gallery-button-text': buttonText(theme.accent), '--gallery-radius': `${theme.radius}px`, fontFamily: fonts[theme.font] } as CSSProperties}>
    {p.background_image && <ArtImage id={p.background_image} className="art-profile-background" />}
    <div className="art-profile-content"><div className={`art-banner ${p.banner ? '' : 'art-banner-empty'}`}>{p.banner ? <ArtImage id={p.banner} alt={`${p.name} · ${t('artBanner')}`} /> : <span>SruArt<span>GALLERY</span></span>}</div>
      <div className="art-profile-intro"><ArtistAvatar person={{ name: p.name, avatar: p.avatar }} /><span className="art-profile-kicker">SruArt / {t('artGallery')}</span><h1>{p.name}</h1>
        {p.status && <span className="art-profile-status">{t(p.status === 'commissions' ? 'artCommissions' : p.status === 'collab' ? 'artCollab' : 'artPersonal')}</span>}
        <div className="art-profile-stats"><span><strong>{profile.posts}</strong>{t('artWorks')}</span><button type="button" onClick={() => !preview && setPeople('followers')}><strong>{profile.followers}</strong>{t('artFollowers')}</button><button type="button" onClick={() => !preview && setPeople('following')}><strong>{profile.following}</strong>{t('artFollowing')}</button></div>
        {!preview && <div className="art-profile-buttons">{own ? <><Link to={`${artPath}/edit`} className="art-button">{t('artEdit')}</Link><Link to={`${artPath}?mode=saved`} className="art-button art-secondary">{t('artSaved')}</Link></> : <><FollowButton person={{ id: profile.id, name: p.name, avatar: p.avatar, following: profile.followed }} />{p.status === 'commissions' && /^[a-zA-Z0-9_]{5,32}$/.test(profile.username) && <button type="button" className="art-button art-secondary" onClick={() => openLink(`https://t.me/${profile.username}`)}>{t('artContact')}</button>}</>}</div>}
      </div>
      <div className="art-profile-blocks">{p.blocks.map(block => <div key={block}>{blocks[block]}</div>)}</div>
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
