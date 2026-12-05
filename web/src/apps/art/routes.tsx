import { NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useState } from 'react';
import { needsRules, useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { AppHeader, Icon, Skeleton } from '@/shared/ui';
import { RulesContent, RulesPage } from '@/core/profile/RulesPage';
import { ArtFeed, ArtPostPage } from './Feed';
import { artPath } from './model';
import { ArtDirtyContext } from './unsaved';
import { useTabMemory } from '@/app/tabMemory';
import './art.css';
import './profile.css';

const Composer = lazy(() => import('./Composer').then(module => ({ default: module.Composer })));

const GalleryPage = lazy(() => import('./Gallery').then(module => ({ default: module.GalleryPage })));

const ProfileEditor = lazy(() => import('./ProfileEditor').then(module => ({ default: module.ProfileEditor })));

const ContestsPage = lazy(() => import('./Contests').then(module => ({ default: module.ContestsPage })));

const ContestPage = lazy(() => import('./Contests').then(module => ({ default: module.ContestPage })));

function Layout() {
  const { me } = useSession(); const t = useT(); const navigate = useNavigate(); const location = useLocation();
  const [dirty, setDirty] = useState(false);
  const memory = useTabMemory();
  const feedTo = location.pathname === artPath ? artPath + location.search : memory?.artFeed?.to ?? artPath;
  const mayLeave = () => !dirty || window.confirm(t('artDiscard'));
  return <ArtDirtyContext.Provider value={setDirty}><div className="art-shell" onClickCapture={event => { if ((event.target as Element).closest('a') && !mayLeave()) { event.preventDefault(); event.stopPropagation(); } }}>
    <AppHeader title="SruArt" leadingIcon="palette" onBack={() => {
      if (!mayLeave()) return;
      if (location.pathname !== artPath && window.history.state?.idx > 0) navigate(-1);
      else navigate(location.pathname === artPath ? '/apps' : artPath);
    }} trailing={<>
      <button type="button" className="art-icon" onClick={() => { if (mayLeave()) navigate(`${artPath}/rules`); }} aria-label={t('artRules')}><Icon name="info" /></button>
      <button type="button" className="art-icon" onClick={() => { if (mayLeave()) navigate(`${artPath}/contests`); }} aria-label={t('artContests')}><Icon name="star" /></button>
    </>} />
    <main className="art-main motion-screen"><Suspense fallback={<div role="status" aria-label={t('loading')}><Skeleton className="h-24" /></div>}><Outlet /></Suspense></main><nav className="art-nav" aria-label="SruArt"><NavLink to={feedTo} state={{ restoreArtFeed: true }} end><Icon name="dynamic_feed" /><span>{t('artFeed')}</span></NavLink><NavLink to={`${artPath}/new`} className="art-nav-new" aria-label={t('artNew')}><Icon name="add" size={28} /></NavLink><NavLink to={`${artPath}/gallery/${me!.id}`}><Icon name="palette" /><span>{t('artGallery')}</span></NavLink></nav>
  </div></ArtDirtyContext.Provider>;
}
export default function ArtRoutes() {
  const { me } = useSession();
  if (needsRules(me, 'art')) return <RulesPage scope="art" required />;
  return <Routes><Route element={<Layout />}><Route index element={<ArtFeed />} /><Route path="new" element={<Composer />} /><Route path="gallery/:id" element={<GalleryPage />} /><Route path="edit" element={<ProfileEditor />} /><Route path="post/:id" element={<ArtPostPage />} /><Route path="contests" element={<ContestsPage />} /><Route path="contests/:id" element={<ContestPage />} /><Route path="rules" element={<div className="art-page"><RulesContent scope="art" /></div>} /></Route></Routes>;
}
