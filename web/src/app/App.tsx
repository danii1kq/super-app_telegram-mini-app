import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { installPullToRefresh } from '../../../shared/miniapp';
import { useT } from '@/shared/i18n';
import { needsRules, useSession } from './session';
import { useZenAccess } from './zenAccess';
import { SessionGate } from './SessionGate';
import { startParam } from '@/shared/telegram/sdk';
import { BackButton } from '@/shared/telegram/hooks';
import { AppShell } from './AppShell';
import { launchDestination } from './launch';
import { FeedPage } from '@/core/social/FeedPage';
import { AppHeader, Banner, Screen, ScreenSkeleton, SecondaryButton } from '@/shared/ui';
import { ZenLoading } from '@/apps/zen/ZenLoading';

const PostPage = lazy(() => import('@/core/social/PostPage').then(module => ({ default: module.PostPage })));
const TodayPage = lazy(() => import('@/core/today/TodayPage').then(module => ({ default: module.TodayPage })));
const RulesPage = lazy(() => import('@/core/profile/RulesPage').then(module => ({ default: module.RulesPage })));
const PostComposerPage = lazy(() => import('@/core/social/PostComposerPage').then(module => ({ default: module.PostComposerPage })));
const UserProfilePage = lazy(() => import('@/core/profile/UserProfilePage').then(module => ({ default: module.UserProfilePage })));
const FriendsPage = lazy(() => import('@/core/social/FriendsPage').then(module => ({ default: module.FriendsPage })));
const CataloguePage = lazy(() => import('@/apps/CataloguePage').then(module => ({ default: module.CataloguePage })));
const SupportPage = lazy(() => import('@/apps/SupportPage').then(module => ({ default: module.SupportPage })));
const ProfilePage = lazy(() => import('@/core/profile/ProfilePage').then(module => ({ default: module.ProfilePage })));
const ActivityPage = lazy(() => import('@/core/profile/ActivityPage').then(module => ({ default: module.ActivityPage })));
const CollectionsPage = lazy(() => import('@/core/collections/CollectionsPage').then(module => ({ default: module.CollectionsPage })));
const ChangelogPage = lazy(() => import('@/core/profile/ChangelogPage').then(module => ({ default: module.ChangelogPage })));
const PersonFriendsPage = lazy(() => import('@/core/profile/PersonFriendsPage').then(module => ({ default: module.PersonFriendsPage })));
const ModPage = lazy(() => import('@/core/moderation/ModPage').then(module => ({ default: module.ModPage })));
const PersonalModerationPage = lazy(() => import('@/core/moderation/PersonalModerationPage').then(module => ({ default: module.PersonalModerationPage })));
const BlockedAppealsPage = lazy(() => import('@/core/moderation/BlockedAppealsPage').then(module => ({ default: module.BlockedAppealsPage })));
const AdminPage = lazy(() => import('@/core/moderation/AdminPage').then(module => ({ default: module.AdminPage })));
const DocApp = lazy(() => import('@/apps/doc/routes'));
const DayApp = lazy(() => import('@/apps/day/routes'));
const PulseApp = lazy(() => import('@/apps/pulse/routes'));
const NotesApp = lazy(() => import('@/apps/notes/routes'));
const WorkApp = lazy(() => import('@/apps/work/routes'));
const SplitApp = lazy(() => import('@/apps/split/routes'));
const GameApp = lazy(() => import('@/apps/game/routes'));
const FarmApp = lazy(() => import('@/apps/farm/routes'));
const AuraApp = lazy(() => import('@/apps/aura/routes'));
const TinderApp = lazy(() => import('@/apps/tinder/routes'));
const SkidApp = lazy(() => import('@/apps/skid/routes'));
const ArtApp = lazy(() => import('@/apps/art/routes'));
const ZenApp = lazy(() => import('@/apps/zen/routes'));
const ZenAccessRequired = lazy(() => import('@/apps/zen/ZenAccessRequired'));

function ZenRoute() {
  const access = useZenAccess(true);
  const navigate = useNavigate();
  const t = useT();
  if (access.pending || (access.confirmed === true && access.verifying)) return <ZenLoading />;
  if (access.confirmed === undefined || (access.confirmed && access.failed)) {
    return <Screen header={<AppHeader title="SruZen" leadingIcon="chat_bubble" onBack={() => navigate('/apps')} />}>
      <div className="py-3">
        <Banner tone="danger" icon="error" title={t('retryConnection')}
          action={<SecondaryButton onClick={() => void access.refetch()}>{t('retry')}</SecondaryButton>} />
      </div>
    </Screen>;
  }
  return <Suspense fallback={<ZenLoading />}>{access.confirmed ? <ZenApp /> : <ZenAccessRequired />}</Suspense>;
}

export function App() {
  const { me, status, retry } = useSession();
  const navigate = useNavigate();
  const [launchParam] = useState(startParam);
  const [destination, setDestination] = useState(() => launchDestination(launchParam));
  const path = window.location.pathname;
  const redirect = destination && (path === '/' || path === '/feed') && status === 'ready' && !needsRules(me, 'srunal');
  useEffect(() => {
    if (redirect) { navigate(destination, { replace: true }); setDestination(undefined); }
    else if (path !== '/' && path !== '/feed') setDestination(undefined);
  }, [redirect, destination, navigate, path]);
  const queryClient = useQueryClient();
  const t = useT();
  useEffect(() => installPullToRefresh(async () => {
    if (status !== 'ready') { retry(); return; }
    if (queryClient.isMutating()) return;
    await queryClient.invalidateQueries({ refetchType: 'active' }, { throwOnError: true });
  }, { pull: t('pullRefresh'), release: t('releaseRefresh'), loading: t('refreshing'), failed: t('retryConnection') }), [queryClient, status, retry, t]);
  const home = () => navigate('/feed', { replace: true });
  if (status === 'loading' || redirect) return <ScreenSkeleton path={destination ?? path} />;
  if (status === 'blocked') {
    const query = destination?.split('?')[1] ?? window.location.search;
    return <Suspense fallback={<ScreenSkeleton />}><BlockedAppealsPage appealId={new URLSearchParams(query).get('appeal') ?? ''} /></Suspense>;
  }
  if (status !== 'ready') return <><BackButton onClick={home} /><SessionGate /></>;
  if (needsRules(me, 'srunal')) return <Suspense fallback={<ScreenSkeleton />}><RulesPage scope="srunal" required /></Suspense>;
  return (
    <>
    <BackButton onClick={home} />
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to={destination ?? '/feed'} replace />} />
          <Route path="/feed" element={<FeedPage />} />
          <Route path="/today" element={<TodayPage />} />
          <Route path="/feed/new" element={<PostComposerPage />} />
          <Route path="/posts/:id" element={<PostPage />} />
          <Route path="/people/:id" element={<UserProfilePage />} />
          <Route path="/people/:id/friends" element={<PersonFriendsPage />} />
          <Route path="/friends" element={<FriendsPage />} />
          <Route path="/friends/requests" element={<FriendsPage />} />
          <Route path="/calendar/*" element={<DayApp />} />
          <Route path="/apps" element={<CataloguePage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="/apps/doc/*" element={<DocApp />} />
          <Route path="/apps/day/*" element={<Navigate to="/calendar" replace />} />
          <Route path="/apps/pulse/*" element={<PulseApp />} />
          <Route path="/apps/notes/*" element={<NotesApp />} />
          <Route path="/apps/work/*" element={<WorkApp />} />
          <Route path="/apps/split/*" element={<SplitApp />} />
          <Route path="/apps/game/*" element={<GameApp />} />
          <Route path="/apps/game/farm/*" element={<FarmApp />} />
          <Route path="/apps/game/aura/*" element={<AuraApp />} />
          <Route path="/apps/game/tinder/*" element={<TinderApp />} />
          <Route path="/apps/tinder/*" element={<TinderApp />} />
          <Route path="/apps/skid/*" element={<SkidApp />} />
          <Route path="/apps/art/*" element={<ArtApp />} />
          <Route path="/apps/zen/*" element={<ZenRoute />} />
          <Route path="/apps/farm/*" element={<Navigate to="/apps/game/farm" replace />} />
          <Route path="/apps/aura/*" element={<Navigate to="/apps/game/aura" replace />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/profile/activity" element={<ActivityPage />} />
          <Route path="/profile/collections" element={<CollectionsPage />} />
          <Route path="/profile/rules" element={<RulesPage scope="srunal" />} />
          <Route path="/profile/moderation" element={<PersonalModerationPage />} />
          <Route path="/changelog" element={<ChangelogPage />} />
          <Route path="/mod" element={<ModPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/feed" replace />} />
        </Route>
      </Routes>
    </>
  );
}
