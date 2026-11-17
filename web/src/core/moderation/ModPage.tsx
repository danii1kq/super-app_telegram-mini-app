import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useHideTarget, useMute, useReports, useResolveReport, useWarn } from './api';
import { AppHeader, Banner, Card, Chip, EmptyState, Icon, Screen, Segmented, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';

type State = 'open' | 'resolved' | 'rejected';

/**
 * The moderator queue: reports, the object behind each one, and the actions a
 * moderator may take. Everything here is refused by the server without a role.
 */
export function ModPage() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const [state, setState] = useState<State>('open');
  const reports = useReports(state);
  const resolve = useResolveReport();
  const hide = useHideTarget('post');
  const warn = useWarn();
  const mute = useMute();

  return (
    <Screen header={<AppHeader title={t('modTitle')} onBack={() => navigate('/profile')} leadingIcon="shield" />} bottomSpace>
      <div className="flex flex-col gap-2 pt-3">
        <Segmented
          options={[
            { value: 'open', label: t('modOpen') },
            { value: 'resolved', label: t('modResolved') },
            { value: 'rejected', label: t('modRejected') },
          ]}
          value={state}
          onChange={(next) => setState(next as State)}
        />
        {reports.isLoading ? <Skeleton className="h-24 w-full rounded-xl" /> : null}
        {reports.isError ? <Banner tone="danger" icon="error" title={t('modNoAccess')} /> : null}
        {reports.data?.length === 0 ? <EmptyState icon="inbox" title={t('modEmpty')} /> : null}
        {reports.data?.map((report) => (
          <Card key={report.id} className="gap-2 p-4">
            <div className="flex items-center gap-2">
              <Chip tone={report.state === 'open' ? 'warning' : report.state === 'resolved' ? 'success' : 'neutral'}>
                {report.target_kind} #{report.target_id}
              </Chip>
              <span className="ml-auto text-caption text-ink-2">{report.created_at.slice(0, 10)}</span>
            </div>
            <p className="whitespace-pre-wrap text-body-secondary text-ink">{report.reason}</p>
            {report.state === 'open' ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {report.target_kind === 'post' ? (
                  <button type="button" onClick={() => hide.mutate(report.target_id, { onError: () => feedback(t('error'), 'error') })} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-danger-soft px-3 text-caption font-semibold text-danger">
                    <Icon name="visibility_off" size={17} />{t('modHide')}
                  </button>
                ) : null}
                <button type="button" onClick={() => warn.mutate({ id: report.target_id, note: report.reason }, { onError: () => feedback(t('error'), 'error') })} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-warning-soft px-3 text-caption font-semibold text-warning">
                  <Icon name="warning" size={17} />{t('modWarn')}
                </button>
                <button type="button" onClick={() => mute.mutate({ id: report.target_id, reason: report.reason, duration_hours: 24 }, { onError: () => feedback(t('error'), 'error') })} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-neutral-soft px-3 text-caption font-semibold text-ink-2">
                  <Icon name="volume_off" size={17} />{t('modMute')}
                </button>
                <button type="button" onClick={() => resolve.mutate({ id: report.id, state: 'resolved', note: '' }, { onSuccess: () => feedback(t('saved')), onError: () => feedback(t('error'), 'error') })} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-success-soft px-3 text-caption font-semibold text-success">
                  <Icon name="check" size={17} />{t('modResolve')}
                </button>
                <button type="button" onClick={() => resolve.mutate({ id: report.id, state: 'rejected', note: '' }, { onSuccess: () => feedback(t('saved')), onError: () => feedback(t('error'), 'error') })} className="min-h-11 px-2 text-caption text-ink-2">
                  {t('modReject')}
                </button>
              </div>
            ) : null}
          </Card>
        ))}
      </div>
    </Screen>
  );
}
