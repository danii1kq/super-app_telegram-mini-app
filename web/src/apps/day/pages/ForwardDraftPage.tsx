import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api, ApiError } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { AppHeader, Banner, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { EventComposer, type ForwardDraft } from './EventComposer';

export function ForwardDraftPage() {
  const { token = '' } = useParams();
  const { me } = useSession();
  const navigate = useNavigate();
  const t = useT();
  const valid = /^[A-Za-z0-9_-]{32}$/.test(token);
  const path = '/day/forward/' + token;
  const draft = useQuery({
    queryKey: ['day-forward', me?.id, token],
    queryFn: ({ signal }) => api<ForwardDraft>(path, { signal }),
    enabled: valid && !!me,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const leave = () => navigate('/calendar', { replace: true });
  const discard = useMutation({
    mutationFn: () => api(path, { method: 'DELETE' }),
    onSuccess: leave,
  });
  const expired = !valid || draft.error instanceof ApiError && draft.error.status === 404;
  const cancel = () => {
    if (discard.isPending) return;
    if (draft.data) discard.mutate();
    else leave();
  };
  return <Screen header={<AppHeader title={t('dayForwardTitle')} leadingIcon="event" onBack={cancel} />} reading>
    <div className="mt-3 grid gap-3">
      {expired ? <Banner tone="warning" icon="info" title={t('dayForwardExpired')}>
        <SecondaryButton onClick={leave}>{t('calendar')}</SecondaryButton>
      </Banner> : draft.isPending ? <Skeleton className="h-40" /> : draft.isError ? <Banner tone="danger" icon="error" title={t('error')}>
        <SecondaryButton onClick={() => void draft.refetch()}>{t('retry')}</SecondaryButton>
      </Banner> : <>
        <p className="text-body-secondary text-ink-2">{t('dayForwardReview')}</p>
        {discard.isError && <Banner tone="danger" icon="error" title={t('saveFailed')} />}
        {draft.data && <EventComposer key={token} forward={{ ...draft.data, token }} reminders dismissing={discard.isPending}
          onCancel={cancel} onCreated={(_, event) => navigate('/calendar?event=' + event.id, { replace: true })} />}
      </>}
    </div>
  </Screen>;
}
