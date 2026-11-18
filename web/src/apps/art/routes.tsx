import { NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { AppHeader, BetaBadge, Icon } from '@/shared/ui';
import { ArtFeed, ArtPostPage } from './Feed';
import { Composer } from './Composer';
import { GalleryPage } from './Gallery';
import { ProfileEditor } from './ProfileEditor';
import { ContestsPage, ContestPage } from './Contests';
import { artPath } from './model';
import { ArtDirtyContext } from './unsaved';
import './art.css';
import './profile.css';

function Layout() {
  const { me } = useSession(); const t = useT(); const navigate = useNavigate(); const location = useLocation();
  const [dirty, setDirty] = useState(false);
  const mayLeave = () => !dirty || window.confirm(t('artDiscard'));
  return <ArtDirtyContext.Provider value={setDirty}><div className="art-shell" onClickCapture={event => { if ((event.target as Element).closest('a') && !mayLeave()) { event.preventDefault(); event.stopPropagation(); } }}><AppHeader title={<span className="inline-flex items-center gap-2">SruArt <BetaBadge /></span>} leadingIcon="palette" onBack={() => { if (mayLeave()) navigate(location.pathname === artPath ? '/apps' : artPath); }} trailing={<button type="button" className="art-icon" onClick={() => { if (mayLeave()) navigate(`${artPath}/contests`); }} aria-label={t('artContests')}><Icon name="star" /></button>} />
    <main className="art-main"><Outlet /></main><nav className="art-nav" aria-label="SruArt"><NavLink to={artPath} end><Icon name="dynamic_feed" /><span>{t('artFeed')}</span></NavLink><NavLink to={`${artPath}/new`} className="art-nav-new" aria-label={t('artNew')}><Icon name="add" size={28} /></NavLink><NavLink to={`${artPath}/gallery/${me!.id}`}><Icon name="palette" /><span>{t('artGallery')}</span></NavLink></nav>
  </div></ArtDirtyContext.Provider>;
}
export default function ArtRoutes() {
  return <Routes><Route element={<Layout />}><Route index element={<ArtFeed />} /><Route path="new" element={<Composer />} /><Route path="gallery/:id" element={<GalleryPage />} /><Route path="edit" element={<ProfileEditor />} /><Route path="post/:id" element={<ArtPostPage />} /><Route path="contests" element={<ContestsPage />} /><Route path="contests/:id" element={<ContestPage />} /></Route></Routes>;
}
