import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { validShareId } from '@/core/social/shareLinks';
import { ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { AppHeader, Banner, Card, Screen, Skeleton } from '@/shared/ui';
import { useNow } from '@/shared/useNow';
import { usePulseStatus } from '../api';
import { meetingCopy } from '../meetingCopy';
import { PulseCard } from './PulseCard';
import { PulseMeetingForm } from './PulseMeetingForm';
import { ScheduleMeetingForm } from './ScheduleMeetingForm';

export function PulseStatusPage() {
  const { id = '' } = useParams();
  const { status } = useSession();
  const { lang, t } = useI18n();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState<'calendar' | 'meeting'>();
  const valid = validShareId(id);
  const result = usePulseStatus(id, valid && status === 'ready');
  const now = useNow();
  const unavailable = !valid || result.error instanceof ApiError && [403, 404].includes(result.error.status);
  const data = result.data;
  const back = () => {
    if (form) setForm(undefined);
    else if (state?.fromToday) navigate(-1);
    else navigate('/apps/pulse', { replace: true });
  };
  return <Screen header={<AppHeader title="SruPulse" leadingIcon="bolt" onBack={back} />} reading>
    <div className="grid gap-3 pt-3">
      {unavailable ? <Banner tone="info" icon="event" title={meetingCopy[lang].unavailable} />
        : result.isError ? <Banner tone="danger" icon="error" title={t('error')}
          action={<button className="min-h-11 px-2" type="button" onClick={() => void result.refetch()}>{t('retry')}</button>} />
        : !data ? <Skeleton className="h-40" />
        : form === 'calendar' ? <Card className="p-4"><PulseMeetingForm status={data} onClose={back} /></Card>
        : form === 'meeting' ? <ScheduleMeetingForm status={data} onClose={back}
            onCreated={id => navigate(`/apps/pulse/meetings/${id}`, { replace: true, state })} />
        : <PulseCard key={id} status={data} now={now} onCalendar={() => setForm('calendar')}
            onSchedule={() => setForm('meeting')} onRefresh={result.refetch} refreshing={result.isFetching} />}
    </div>
  </Screen>;
}
