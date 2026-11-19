import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useArtVisibility, useHideTarget, useMute, useReports, useResolveReport, useWarn } from './api';
import { AppHeader, Banner, Card, Chip, EmptyState, Icon, PrimaryButton, Screen, Segmented, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n, useT, type DictKey } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { ApiError } from '@/shared/api/client';
import { showConfirm } from '@/shared/telegram/sdk';

type State = 'open' | 'resolved' | 'rejected';
const categories: Record<string, DictKey> = { spam:'reportSpam', harassment:'reportHarassment', scam:'reportScam', violence:'reportViolence', sexual:'reportSexual', privacy:'reportPrivacy', other:'reportOther' };

export function ModPage() {
  const t = useT();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const [state, setState] = useState<State>('open');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const reports = useReports(state);
  const resolve = useResolveReport();
  const hide = useHideTarget('post');
  const artVisibility = useArtVisibility();
  const warn = useWarn();
  const mute = useMute();
  const act = async (label: string, target: string, action: () => Promise<unknown>) => {
    if (working.current) return;
    working.current = true; setBusy(true);
    try { if (await showConfirm(`${t('modActionConfirm')}: ${label}?\n${target}`)) { await action(); feedback(t('saved')); } }
    catch (cause) { feedback(t(cause instanceof ApiError && cause.status === 403 ? 'modNoAccess' : 'error'), 'error'); }
    finally { working.current = false; setBusy(false); }
  };
  return <Screen header={<AppHeader title={t('modTitle')} onBack={() => navigate('/profile')} leadingIcon="shield" />} bottomSpace>
    <div className="flex flex-col gap-3 pt-3">
      <Segmented options={[{value:'open',label:t('modOpen')},{value:'resolved',label:t('modResolved')},{value:'rejected',label:t('modRejected')}]} value={state} onChange={setState} />
      {reports.isLoading ? <Skeleton className="h-40 w-full rounded-xl" /> : null}
      {reports.isError && !reports.isFetchNextPageError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void reports.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
      {reports.data?.length === 0 ? <EmptyState icon="inbox" title={t('modEmpty')} /> : null}
      {reports.data?.map(report => {
        const artPost = report.target_kind === 'art_post';
        const artProfile = report.target_kind === 'art_profile';
        const kind = t(artPost ? 'modArtPost' : artProfile ? 'modArtProfile' : report.target_kind === 'post' ? 'modPost' : report.target_kind === 'comment' ? 'modComment' : 'modUser');
        const target = report.target_name || `${kind} #${report.target_id}`;
        const hasAuthor = Boolean(report.target_user_id && report.target_user_id !== '0');
        const href = artPost || artProfile
          ? hasAuthor && !report.target_hidden ? `/apps/art/${artPost ? 'post' : 'gallery'}/${report.target_id}` : ''
          : report.target_kind === 'post' ? `/posts/${report.target_id}` : hasAuthor ? `/people/${report.target_user_id}` : '';
        const artAction = t(report.target_hidden ? 'modRestoreArt' : 'modHide');
        return <Card key={report.id} className="gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <Chip tone={state === 'open' ? 'warning' : state === 'resolved' ? 'success' : 'neutral'}>{kind}</Chip>
            <time dateTime={report.created_at} className="text-caption text-ink-2">{formatDateTime(report.created_at, lang)}</time>
          </div>
          <div className="flex min-w-0 items-center justify-between gap-3">
            <p className="min-w-0 break-words text-body-strong text-ink">{target}</p>
            {href ? <Link to={href} className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-caption font-semibold text-accent focus-visible:ring-2 focus-visible:ring-accent">{t('modView')}<Icon name="chevron_right" size={18} /></Link> : null}
          </div>
          <div className="rounded-xl bg-neutral-soft/50 p-3">
            <p className="text-body-secondary-strong text-ink">{t(categories[report.category] ?? 'reportOther')}</p>
            {report.reason !== report.category ? <p className="whitespace-pre-wrap break-words pt-1 text-body-secondary text-ink [overflow-wrap:anywhere]">{report.reason}</p> : null}
          </div>
          {report.resolution_note ? <p className="whitespace-pre-wrap break-words text-caption text-ink-2">{report.resolution_note}</p> : null}
          {artPost && hasAuthor && (report.state === 'open' || report.target_hidden) && <button disabled={busy}
            onClick={() => void act(artAction, target, () => artVisibility.mutateAsync({ id: report.target_id, hide: !report.target_hidden }))}
            className="min-h-11 self-start rounded-xl bg-neutral-soft px-3 text-caption font-semibold text-ink disabled:opacity-40">{artAction}</button>}
          {report.state === 'open' ? <>
            <div className="flex flex-wrap gap-2">
              {report.target_kind === 'post' ? <button disabled={busy} onClick={() => void act(t('modHide'), target, () => hide.mutateAsync(report.target_id))} className="min-h-11 rounded-xl bg-danger-soft px-3 text-caption font-semibold text-danger disabled:opacity-40">{t('modHide')}</button> : null}
              {hasAuthor ? <>
                <button disabled={busy} onClick={() => void act(t('modWarn'), target, () => warn.mutateAsync({id:report.target_user_id,report_id:report.id,note:t('modWarningNote')}))} className="min-h-11 rounded-xl bg-warning-soft px-3 text-caption font-semibold text-warning disabled:opacity-40">{t('modWarn')}</button>
                <button disabled={busy} onClick={() => void act(t('modMute'), target, () => mute.mutateAsync({id:report.target_user_id,report_id:report.id,reason:t('modMuteNote'),duration_hours:24}))} className="min-h-11 rounded-xl bg-neutral-soft px-3 text-caption font-semibold text-ink-2 disabled:opacity-40">{t('modMute')} · {t('modOneDay')}</button>
              </> : null}
            </div>
            <div className="flex gap-2 border-t border-line pt-3">
              <button disabled={busy} onClick={() => void act(t('modResolve'), target, () => resolve.mutateAsync({id:report.id,state:'resolved',note:''}))} className="min-h-11 flex-1 rounded-xl bg-accent-soft px-3 text-caption font-semibold text-accent disabled:opacity-40">{t('modResolve')}</button>
              <button disabled={busy} onClick={() => void act(t('modReject'), target, () => resolve.mutateAsync({id:report.id,state:'rejected',note:''}))} className="min-h-11 flex-1 rounded-xl bg-neutral-soft px-3 text-caption text-ink-2 disabled:opacity-40">{t('modReject')}</button>
            </div>
          </> : null}
        </Card>;
      })}
      {reports.hasNextPage ? <PrimaryButton full disabled={reports.isFetching} progress={reports.isFetchingNextPage} onClick={() => void reports.fetchNextPage()}>{t(reports.isFetchNextPageError ? 'retry' : 'loadMore')}</PrimaryButton> : null}
    </div>
  </Screen>;
}
