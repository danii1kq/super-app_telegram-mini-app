import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { ShareButton } from '@/core/social/ShareButton';
import { validShareId } from '@/core/social/shareLinks';
import { ApiError } from '@/shared/api/client';
import { useI18n, type Lang } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { showConfirm } from '@/shared/telegram/sdk';
import { AppHeader, Banner, Card, Icon, PrimaryButton, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { useNow } from '@/shared/useNow';
import { usePulseMeeting, type PulseMeeting } from '../api';
import { meetingCopy } from '../meetingCopy';
import { useChangeMeeting } from '../mutations';
import { localDateTime, scheduledMeetingInput } from '../time';
import { inputClass } from './ScheduleMeetingForm';

function MeetingTime({ meeting, lang }: { meeting: PulseMeeting; lang: Lang }) {
  return <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-ink-2">
    <time dateTime={meeting.starts_at}>{formatDateTime(meeting.starts_at, lang)}</time>
    <span aria-hidden>·</span>
    <time dateTime={meeting.ends_at}>{formatDateTime(meeting.ends_at, lang)}</time>
  </span>;
}

export function PulseMeetingLink({ meeting }: { meeting: PulseMeeting }) {
  const { lang } = useI18n();
  const copy = meetingCopy[lang];
  return <Link to={`/apps/pulse/meetings/${meeting.id}`}
    className="flex min-h-16 items-center gap-3 rounded-xl px-2 py-2 focus-visible:outline-2 focus-visible:outline-accent">
    <Icon name="event" size={23} className="shrink-0 text-accent" />
    <div className="min-w-0 flex-1 break-words">
      <p className="text-body-strong text-ink">{meeting.title}</p>
      <MeetingTime meeting={meeting} lang={lang} />
      <p className="text-caption text-accent">{copy[meeting.attendance]}</p>
    </div>
    <Icon name="chevron_right" size={19} className="shrink-0 text-ink-2" />
  </Link>;
}

export function PulseMeetingPage() {
  const { id = '' } = useParams();
  const { status } = useSession();
  const { lang, t } = useI18n();
  const copy = meetingCopy[lang];
  const { state } = useLocation();
  const navigate = useNavigate();
  const back = () => {
    if (state?.fromCalendar || state?.fromToday) navigate(-1);
    else navigate('/apps/pulse', { replace: true });
  };
  const valid = validShareId(id);
  const result = usePulseMeeting(id, valid && status === 'ready');
  const missing = !valid || result.error instanceof ApiError && [403, 404].includes(result.error.status);
  return <Screen header={<AppHeader title={copy.details} leadingIcon="event" onBack={back} />} reading>
    <div className="grid gap-3 pt-3">
      {missing ? <Banner tone="info" icon="event" title={copy.unavailable} />
        : result.isError ? <Banner tone="danger" icon="error" title={t('error')}
          action={<button className="min-h-11 px-2" type="button" onClick={() => void result.refetch()}>{t('retry')}</button>} />
        : result.data ? <MeetingDetails key={id} meeting={result.data} />
        : <Skeleton className="h-40" />}
    </div>
  </Screen>;
}

function MeetingDetails({ meeting }: { meeting: PulseMeeting }) {
  const { lang, t } = useI18n();
  const copy = meetingCopy[lang];
  const mutation = useChangeMeeting(meeting.id);
  const [editing, setEditing] = useState(false);
  const now = useNow();
  const confirming = useRef(false);
  const cancelled = Boolean(meeting.cancelled_at);
  const canRespond = !meeting.mine && !cancelled && Date.parse(meeting.starts_at) > now;
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  const changed = mutation.error instanceof ApiError && mutation.error.code === 'meeting_changed';
  const canMove = meeting.mine && !cancelled && Date.parse(meeting.starts_at) > now;
  const cancel = async () => {
    if (confirming.current || mutation.isPending) return;
    confirming.current = true;
    try {
      if (await showConfirm(copy.confirmCancel)) mutation.mutate({ cancel: true });
    } finally {
      confirming.current = false;
    }
  };

  return <>
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-2">
        <h2 className="min-w-0 flex-1 break-words text-headline-md text-ink">{meeting.title}</h2>
        {!cancelled && meeting.mine && <ShareButton payload={`pulse_meeting_${meeting.id}`} withLabel />}
      </div>
      <MeetingTime meeting={meeting} lang={lang} />
      {cancelled ? <p className="text-body-strong text-danger">{copy.cancelled}</p> : <>
        <p className="flex flex-wrap gap-x-2 text-body-secondary text-ink-2">
          <span>{copy.responseCount} · {meeting.going}</span>
          {!meeting.mine && <span>{copy[meeting.attendance]}</span>}
        </p>
        {canRespond ? <div className="flex flex-wrap gap-2">
          <PrimaryButton disabled={mutation.isPending || meeting.attendance === 'going'}
            onClick={() => mutation.mutate({ attendance: 'going', revision: meeting.revision })}>{copy.confirm}</PrimaryButton>
          <SecondaryButton disabled={mutation.isPending || meeting.attendance === 'declined'}
            onClick={() => mutation.mutate({ attendance: 'declined', revision: meeting.revision })}>{copy.decline}</SecondaryButton>
        </div> : !meeting.mine && <p className="text-caption text-ink-2">{copy.started}</p>}
        <div className="flex flex-wrap gap-2">
          {canMove && !editing && <SecondaryButton disabled={mutation.isPending} onClick={() => {
            mutation.reset();
            setEditing(true);
          }}>{copy.move}</SecondaryButton>}
          {meeting.attendance === 'going' && <SecondaryButton disabled={mutation.isPending}
            onClick={() => mutation.mutate({ enabled: !meeting.in_calendar })}>
            {meeting.in_calendar ? copy.removeCalendar : copy.addCalendar}
          </SecondaryButton>}
          {meeting.mine && <button type="button" disabled={mutation.isPending} onClick={() => void cancel()}
            className="min-h-11 px-2 text-body-secondary-strong text-danger disabled:opacity-50">{copy.cancelMeeting}</button>}
        </div>
      </>}
      {mutation.isError && <Banner tone="danger" icon="error" title={changed ? copy.changed :
        conflict ? copy.started : t('saveFailed')} />}
    </Card>
    {editing && canMove && <MoveMeetingForm key={meeting.revision} meeting={meeting} pending={mutation.isPending}
      onClose={() => setEditing(false)} onSave={input => mutation.mutate(input, { onSuccess: () => setEditing(false) })} />}
    {meeting.mine && Boolean(meeting.members?.length) && <Card className="gap-2 p-4">
      <h3 className="text-body-strong text-ink">{copy.attendees}</h3>
      <ul className="divide-y divide-line">
        {meeting.members?.map(member => <li className="flex min-h-11 items-center justify-between gap-3 py-1" key={member.id}>
          <span className="min-w-0 break-words text-body-secondary text-ink">{member.public_name}</span>
          <span className="text-caption text-ink-2">{copy[member.attendance]}</span>
        </li>)}
      </ul>
    </Card>}
  </>;
}

function MoveMeetingForm({ meeting, pending, onClose, onSave }: {
  meeting: PulseMeeting; pending: boolean; onClose: () => void;
  onSave: (input: { starts_at: string; ends_at: string; revision: number }) => void;
}) {
  const { lang, t } = useI18n();
  const copy = meetingCopy[lang];
  const [start, setStart] = useState(() => localDateTime(new Date(meeting.starts_at)));
  const [end, setEnd] = useState(() => localDateTime(new Date(meeting.ends_at)));
  const input = scheduledMeetingInput('Pulse', start, end);
  const changed = start !== localDateTime(new Date(meeting.starts_at)) || end !== localDateTime(new Date(meeting.ends_at));
  return <Card className="gap-3 p-4">
    <p className="text-body-secondary text-ink-2">{copy.moveHint}</p>
    <form className="grid gap-3" onSubmit={event => {
      event.preventDefault();
      if (changed && input && !pending) onSave({ starts_at: input.starts_at, ends_at: input.ends_at, revision: meeting.revision });
    }}>
      <label className="grid gap-1 text-caption text-ink-2">{t('pulseCalendarStart')}
        <input type="datetime-local" className={inputClass} value={start} required disabled={pending}
          onChange={event => setStart(event.target.value)} />
      </label>
      <label className="grid gap-1 text-caption text-ink-2">{t('pulseCalendarEnd')}
        <input type="datetime-local" className={inputClass} value={end} required disabled={pending}
          onChange={event => setEnd(event.target.value)} />
      </label>
      {!input && <p className="text-body-secondary text-danger">{copy.invalidTime}</p>}
      <div className="flex flex-wrap gap-2">
        <SecondaryButton onClick={onClose} disabled={pending}>{t('cancel')}</SecondaryButton>
        <PrimaryButton type="submit" progress={pending} disabled={!changed || !input}>{copy.move}</PrimaryButton>
      </div>
    </form>
  </Card>;
}
