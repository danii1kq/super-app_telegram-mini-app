import { useState, type ReactNode } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useI18n, type DictKey } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { AppHeader, Banner, Card, Chip, EmptyState, Screen, SecondaryButton, Segmented, Skeleton } from '@/shared/ui';
import { AppealAction, Appeals } from './Appeals';

export interface Decision {
  id: string;
  source: 'action' | 'restriction';
  kind: 'hide' | 'warn' | 'mute' | 'ban';
  target_kind: 'post' | 'comment' | 'art_post' | 'art_comment' | 'user';
  target_id: string;
  created_at: string;
  expires_at?: string;
  status: 'active' | 'expired' | 'lifted' | 'ended';
  reason: string;
  excerpt?: string;
  has_attachment?: boolean;
  appeal_id?: string;
}

export interface DecisionPage { items: Decision[]; next: string }
type Section = 'hidden' | 'penalties' | 'appeals';
const targetLabels: Record<Decision['target_kind'], DictKey> = {
  post: 'modPost', comment: 'modComment', art_post: 'modArtPost', art_comment: 'modArtComment', user: 'modUser',
};
const decisionLabels = { warn: 'myWarning', mute: 'myMute', ban: 'myBan' } as const;
const statusLabels: Record<Decision['status'], DictKey> = {
  active: 'myActive', expired: 'myExpired', lifted: 'myLifted', ended: 'myLifted',
};

export function DecisionCard({ item, children }: { item: Decision; children?: ReactNode }) {
  const { t, lang } = useI18n();
  return <Card className="gap-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-body-strong">{t(item.kind === 'hide' ? targetLabels[item.target_kind] : decisionLabels[item.kind])}</h2>
      <Chip tone={item.status === 'active' ? 'warning' : 'neutral'}>
        {t(item.kind === 'hide' ? 'modHidden' : statusLabels[item.status])}
      </Chip>
    </div>
    <time dateTime={item.created_at} className="text-caption text-ink-2">{formatDateTime(item.created_at, lang)}</time>
    {item.excerpt && <p className="whitespace-pre-wrap break-words text-body [overflow-wrap:anywhere]">{item.excerpt}</p>}
    {item.has_attachment && <p className="text-caption text-ink-2">{t('myHasAttachment')}</p>}
    <div className="rounded-xl bg-neutral-soft/60 p-3">
      <p className="text-caption font-semibold text-ink-2">{t('myReason')}</p>
      <p className="whitespace-pre-wrap break-words text-body-secondary [overflow-wrap:anywhere]">{item.reason || t('myNoReason')}</p>
    </div>
    {(item.kind === 'ban' || item.kind === 'mute') && <p className="text-caption text-ink-2">
      {item.expires_at ? t('myUntil').replace('{date}', formatDateTime(item.expires_at, lang)) : t('myPermanent')}
    </p>}
    {children}
  </Card>;
}

export function PersonalModerationPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { me } = useSession();
  const [params, setParams] = useSearchParams();
  const appealId = params.get('appeal') ?? '';
  const [section, setSection] = useState<Section>('hidden');
  const selected = appealId ? 'appeals' : section;
  const history = useInfiniteQuery({
    queryKey: ['moderation', 'personal', me?.id, selected],
    queryFn: ({ pageParam, signal }) => api<DecisionPage>(`/me/moderation?section=${selected}&before=${encodeURIComponent(pageParam)}`, { signal }),
    initialPageParam: '',
    getNextPageParam: page => page.next || undefined,
    enabled: selected !== 'appeals',
  });
  const items = history.data?.pages.flatMap(page => page.items) ?? [];
  return <Screen header={<AppHeader title={t('myModeration')} leadingIcon="shield" onBack={() => navigate('/profile')} />}>
    <section className="mx-auto flex w-full max-w-[680px] flex-col gap-3 pt-4">
      <Segmented options={[{ value: 'hidden', label: t('myHidden') }, { value: 'penalties', label: t('myPenalties') }, { value: 'appeals', label: t('appeals') }]}
        value={selected} onChange={next => { setSection(next); if (appealId) setParams({}, { replace: true }); }} />
      {selected === 'appeals' ? <>
        {appealId && <SecondaryButton onClick={() => { setSection('appeals'); setParams({}, { replace: true }); }}>{t('appeals')}</SecondaryButton>}
        <Appeals mode="personal" appealId={appealId} />
      </> : <>
      {history.isPending && <Skeleton className="h-28 rounded-xl" />}
      {history.isError && !history.isFetchNextPageError && <Banner tone="danger" icon="error" title={t('error')}
        action={<button type="button" onClick={() => void history.refetch()}>{t('retry')}</button>} />}
      {history.isSuccess && items.length === 0 && <EmptyState icon="shield" title={t(selected === 'hidden' ? 'myNoHidden' : 'myNoPenalties')} />}
      {items.map(item => <DecisionCard key={`${item.source}:${item.id}`} item={item}><AppealAction item={item} /></DecisionCard>)}
      {history.hasNextPage && <SecondaryButton onClick={() => void history.fetchNextPage()} disabled={history.isFetching}>
        {t(history.isFetchNextPageError ? 'retry' : 'loadMore')}
      </SecondaryButton>}
      </>}
    </section>
  </Screen>;
}
