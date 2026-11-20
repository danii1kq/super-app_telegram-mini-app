import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { initData } from '@/shared/telegram/sdk';
import { Banner, Card, Chip, EmptyState, PrimaryButton, SecondaryButton, Segmented, Skeleton } from '@/shared/ui';
import type { Decision } from './PersonalModerationPage';

type AppealState = 'pending' | 'accepted' | 'rejected' | 'superseded';
type Mode = 'personal' | 'staff' | 'blocked';
interface Appeal {
  id: string;
  decision_id: string;
  kind: Decision['kind'];
  target_kind: Decision['target_kind'];
  target_id: string;
  owner_id?: string;
  state: AppealState;
  body: string;
  reason?: string;
  reply?: string;
  created_at: string;
}
interface AppealPage { items: Appeal[]; next: string }
const appealStatus = {
  pending: 'appealPending', accepted: 'appealAccepted', rejected: 'appealRejected', superseded: 'appealSuperseded',
} as const;
const decisionKind = { warn: 'myWarning', mute: 'myMute', ban: 'myBan', hide: 'modHidden' } as const;
const hiddenKind = { post: 'modPost', comment: 'modComment', art_post: 'modArtPost', art_comment: 'modArtComment', user: 'modUser' } as const;

export function blockedRequest<T>(section: string, before = '', appeal?: unknown, appealId = '') {
  return api<T>(`/auth/telegram/moderation/${section}?before=${encodeURIComponent(before)}&appeal_id=${encodeURIComponent(appealId)}`,
    { method: 'POST', body: { init_data: initData(), appeal } });
}

export function AppealAction({ item, blocked = false }: { item: Decision; blocked?: boolean }) {
  const { t } = useI18n();
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const create = useMutation({
    mutationFn: () => {
      const appeal = { source: item.source, decision_id: item.id, body: body.trim() };
      return blocked ? blockedRequest('submit', '', appeal) : api('/me/moderation/appeals', { method: 'POST', body: appeal });
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['moderation'] });
      setOpen(false);
      setBody('');
    },
  });
  if (item.appeal_id) return <p className="text-caption text-ink-2">{t('appealSubmitted')}</p>;
  if (item.status !== 'active') return null;
  if (!open) return <SecondaryButton onClick={() => setOpen(true)}>{t('appealStart')}</SecondaryButton>;
  return <form className="flex flex-col gap-2" onSubmit={event => {
    event.preventDefault();
    if (body.trim() && !create.isPending) create.mutate();
  }}>
    <label className="flex flex-col gap-1 text-body-secondary">
      {t('appealText')}
      <textarea required rows={3} maxLength={1000} value={body} disabled={create.isPending}
        onChange={event => setBody(event.target.value)} className="rounded-xl border border-line bg-page p-3" />
    </label>
    {create.isError && <p role="alert" className="text-caption text-danger">{t('saveFailed')}</p>}
    <div className="flex gap-2">
      <PrimaryButton type="submit" disabled={!body.trim() || create.isPending}>{t('send')}</PrimaryButton>
      <SecondaryButton disabled={create.isPending} onClick={() => setOpen(false)}>{t('cancel')}</SecondaryButton>
    </div>
  </form>;
}

function AppealCard({ item, staff }: { item: Appeal; staff: boolean }) {
  const { t, lang } = useI18n();
  const { me } = useSession();
  const cache = useQueryClient();
  const [reply, setReply] = useState('');
  const review = useMutation({
    mutationFn: (state: 'accepted' | 'rejected') => api(`/mod/appeals/${item.id}/resolve`, {
      method: 'POST', body: { state, reply: reply.trim() },
    }),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['moderation'] }),
        cache.invalidateQueries({ queryKey: ['social'] }),
        cache.invalidateQueries({ queryKey: ['art'] }),
        cache.resetQueries({ queryKey: ['art-images'] }),
      ]);
    },
  });
  return <Card className="gap-2 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-body-strong">{t(item.kind === 'hide' ? hiddenKind[item.target_kind] : decisionKind[item.kind])} · #{item.target_id}</h2>
      <Chip tone={item.state === 'accepted' ? 'success' : item.state === 'pending' ? 'warning' : 'neutral'}>{t(appealStatus[item.state])}</Chip>
    </div>
    <time className="text-caption text-ink-2" dateTime={item.created_at}>{formatDateTime(item.created_at, lang)}</time>
    {staff && item.reason && <p className="whitespace-pre-wrap break-words text-caption text-ink-2 [overflow-wrap:anywhere]">{t('myReason')} · {item.reason}</p>}
    <p className="whitespace-pre-wrap break-words text-body-secondary [overflow-wrap:anywhere]">{item.body}</p>
    {item.reply && <div className="rounded-xl bg-neutral-soft/60 p-3">
      <p className="text-caption font-semibold text-ink-2">{t('appealReply')}</p>
      <p className="whitespace-pre-wrap break-words text-body-secondary [overflow-wrap:anywhere]">{item.reply}</p>
    </div>}
    {staff && item.owner_id !== me?.id && item.state === 'pending' && <div className="flex flex-col gap-2 border-t border-line pt-2">
      <label className="flex flex-col gap-1 text-body-secondary">
        {t('appealReply')}
        <textarea rows={2} maxLength={1000} value={reply} onChange={event => setReply(event.target.value)}
          disabled={review.isPending} className="rounded-xl border border-line bg-page p-3" />
      </label>
      {review.isError && <p role="alert" className="text-caption text-danger">{t('saveFailed')}</p>}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton disabled={!reply.trim() || review.isPending} onClick={() => review.mutate('accepted')}>{t('appealAccept')}</PrimaryButton>
        <SecondaryButton disabled={!reply.trim() || review.isPending} onClick={() => review.mutate('rejected')}>{t('modReject')}</SecondaryButton>
      </div>
    </div>}
  </Card>;
}

export function Appeals({ mode, appealId = '' }: { mode: Mode; appealId?: string }) {
  const { t } = useI18n();
  const { me } = useSession();
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const listing = useInfiniteQuery({
    queryKey: ['moderation', 'appeals', mode, me?.id, tab, appealId],
    queryFn: ({ signal, pageParam }) => mode === 'blocked' ? blockedRequest<AppealPage>('appeals', pageParam, undefined, appealId)
      : api<AppealPage>(`${mode === 'staff' ? '/mod/appeals' : '/me/moderation/appeals'}?before=${pageParam}&appeal_id=${encodeURIComponent(appealId)}&closed=${tab === 'closed' ? '1' : '0'}`, { signal }),
    initialPageParam: '',
    getNextPageParam: page => page.next || undefined,
  });
  const items = listing.data?.pages.flatMap(page => page.items) ?? [];
  return <>
    {mode === 'staff' && <Segmented options={[{ value: 'open', label: t('appealPending') }, { value: 'closed', label: t('modResolved') }]}
      value={tab} onChange={setTab} />}
    {listing.isPending && <Skeleton className="h-24 rounded-xl" />}
    {listing.isError && !listing.isFetchNextPageError && <Banner tone="danger" icon="error" title={t('error')}
      action={<button type="button" onClick={() => void listing.refetch()}>{t('retry')}</button>} />}
    {listing.isSuccess && items.length === 0 && <EmptyState icon="inbox" title={t('appealEmpty')} />}
    {items.map(item => <AppealCard key={item.id} item={item} staff={mode === 'staff'} />)}
    {listing.hasNextPage && <SecondaryButton onClick={() => void listing.fetchNextPage()} disabled={listing.isFetching}>
      {t(listing.isFetchNextPageError ? 'retry' : 'loadMore')}
    </SecondaryButton>}
  </>;
}
