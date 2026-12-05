import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useAdminUsers, useAudit, useBan, useSetRole, useSetZenAccess } from './api';
import { zenAdminCopy } from '@/apps/zen/adminCopy';
import { DeepSeekCheck } from '@/apps/zen/DeepSeekCheck';
import { AppHeader, Banner, Card, Chip, EmptyState, Icon, Screen, Segmented, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n } from '@/shared/i18n';
import { AdminZenReports } from '@/apps/zen/AdminReports';
import { newsCopy } from '@/core/profile/newsCopy';

type Tab = 'users' | 'audit' | 'zen' | 'news';
const PublishAnnouncement = lazy(() => import('./PublishAnnouncement'));

/**
 * The admin panel: roles, bans and the audit log. A moderator cannot reach it,
 * and the server enforces that regardless of what this screen renders.
 */
export function AdminPage() {
  const { me } = useSession();
  const { t, lang } = useI18n();
  const zen = zenAdminCopy[lang];
  const navigate = useNavigate();
  const feedback = useFeedback();
  const [tab, setTab] = useState<Tab>('users');
  const [query, setQuery] = useState('');
  const users = useAdminUsers(query);
  const audit = useAudit();
  const setRole = useSetRole();
  const setZenAccess = useSetZenAccess();
  const ban = useBan(true);
  const unban = useBan(false);

  return (
    <Screen header={<AppHeader title={t('adminTitle')} onBack={() => navigate('/profile')} leadingIcon="admin_panel_settings" />} bottomSpace>
      <div className="flex flex-col gap-2 pt-3">
        <Segmented<Tab>
          options={[
            { value: 'users', label: t('adminUsers') },
            { value: 'audit', label: t('adminAudit') },
            ...(me?.role === 'admin' ? [{ value: 'zen' as const, label: 'SruZen' },
              { value: 'news' as const, label: newsCopy[lang].title }] : []),
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === 'zen' && me?.role === 'admin' ? <>
          <DeepSeekCheck />
          <AdminZenReports />
        </> : tab === 'news' && me?.role === 'admin' ? <Suspense fallback={<Skeleton className="h-32 rounded-xl" />}>
          <PublishAnnouncement />
        </Suspense> : tab === 'users' ? (
          <>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('adminSearch')}
              maxLength={80}
              className="h-12 w-full rounded-xl bg-neutral-soft/60 px-3 text-body-lg text-ink outline-none placeholder:text-hint"
            />
            {query.trim().length < 2 ? <p className="px-1 text-caption text-ink-2">{t('adminSearchHint')}</p> : null}
            {users.isLoading ? <Skeleton className="h-20 w-full rounded-xl" /> : null}
            {users.isError ? <Banner tone="danger" icon="error" title={t('modNoAccess')} /> : null}
            {users.data?.length === 0 ? <EmptyState icon="person_search" title={t('adminNoUsers')} /> : null}
            {users.data?.map((person) => (
              <Card key={person.id} className="gap-2 p-4">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-body-strong text-ink">{person.public_name}</span>
                    {person.username ? <span className="block truncate text-caption text-ink-2">@{person.username}</span> : null}
                  </div>
                  <Chip tone={person.role === 'admin' ? 'danger' : person.role === 'moderator' ? 'warning' : 'neutral'}>{person.role}</Chip>
                  {person.status !== 'active' ? <Chip tone="danger">{person.status}</Chip> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['user', 'moderator', 'admin'] as const).map((role) => (
                    <button
                      key={role}
                      type="button"
                      disabled={person.role === role || setRole.isPending}
                      onClick={() => setRole.mutate({ id: person.id, role }, { onSuccess: () => feedback(t('saved')), onError: () => feedback(t('error'), 'error') })}
                      className={person.role === role ? 'min-h-10 rounded-xl bg-accent-soft px-3 text-caption font-semibold text-accent opacity-60' : 'min-h-10 rounded-xl bg-neutral-soft px-3 text-caption text-ink-2'}
                    >
                      {role}
                    </button>
                  ))}
                  {person.status === 'active' ? (
                    <button type="button" onClick={() => ban.mutate({ id: person.id, reason: t('adminBanReason') }, { onSuccess: () => feedback(t('saved')), onError: () => feedback(t('error'), 'error') })} className="flex min-h-10 items-center gap-1 rounded-xl bg-danger-soft px-3 text-caption font-semibold text-danger">
                      <Icon name="block" size={16} />{t('adminBan')}
                    </button>
                  ) : (
                    <button type="button" onClick={() => unban.mutate({ id: person.id, reason: '' }, { onSuccess: () => feedback(t('saved')), onError: () => feedback(t('error'), 'error') })} className="flex min-h-10 items-center gap-1 rounded-xl bg-success-soft px-3 text-caption font-semibold text-success">
                      <Icon name="lock_open" size={16} />{t('adminUnban')}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body-secondary-strong text-ink">{zen.access}</span>
                    <Chip tone={person.sruzen_access ? 'success' : person.sruzen_access_granted ? 'warning' : 'neutral'}>
                      {person.role === 'admin' && person.sruzen_access ? zen.implicit
                        : person.sruzen_access ? zen.allowed
                        : person.sruzen_access_granted ? zen.blocked : zen.restricted}
                    </Chip>
                  </div>
                  {person.role !== 'admin' && (person.sruzen_access_granted || person.status === 'active') ? (
                    <button
                      type="button"
                      disabled={setZenAccess.isPending}
                      onClick={() => setZenAccess.mutate({ id: person.id, enabled: !person.sruzen_access_granted }, {
                        onSuccess: () => feedback(t('saved')),
                        onError: () => feedback(t('error'), 'error'),
                      })}
                      className={`motion-tap inline-flex min-h-11 items-center rounded-xl px-3 text-body-secondary-strong focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${person.sruzen_access_granted ? 'bg-neutral-soft text-ink' : 'bg-accent-soft text-accent'}`}
                    >
                      {person.sruzen_access_granted ? zen.revoke : zen.grant}
                    </button>
                  ) : null}
                </div>
              </Card>
            ))}
          </>
        ) : (
          <>
            {audit.isLoading ? <Skeleton className="h-20 w-full rounded-xl" /> : null}
            {audit.isError ? <Banner tone="danger" icon="error" title={t('modNoAccess')} /> : null}
            {audit.data?.length === 0 ? <EmptyState icon="history" title={t('adminNoAudit')} /> : null}
            {audit.data?.map((entry) => (
              <Card key={entry.id} className="flex-row items-center gap-2 p-3">
                <Icon name="history" size={18} className="shrink-0 text-ink-2" />
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-body-secondary text-ink">
                    {entry.action === 'sruzen_access_granted' ? zen.auditGrant : entry.action === 'sruzen_access_revoked' ? zen.auditRevoke : entry.action} · {entry.target_kind} #{entry.target_id}
                  </span>
                  <span className="block truncate text-caption text-ink-2">{entry.moderator} · {entry.created_at.slice(0, 16).replace('T', ' ')}</span>
                </div>
              </Card>
            ))}
          </>
        )}
      </div>
    </Screen>
  );
}
