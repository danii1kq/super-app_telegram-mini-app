import { useRef, useState } from 'react';
import { ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { Card, FieldError, PrimaryButton, SecondaryButton } from '@/shared/ui';
import { type PulseStatus } from '../api';
import { meetingCopy } from '../meetingCopy';
import { useScheduleMeeting } from '../mutations';
import { localDateTime, scheduledMeetingInput } from '../time';

export const inputClass = 'h-12 min-w-0 w-full rounded-xl bg-neutral-soft/60 px-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent';

export function ScheduleMeetingForm({ status, onClose, onCreated }: {
  status: PulseStatus; onClose: () => void; onCreated: (id: string) => void;
}) {
  const { lang, t } = useI18n();
  const copy = meetingCopy[lang];
  const schedule = useScheduleMeeting(status.id);
  const [title, setTitle] = useState(status.text.slice(0, 200));
  const [start, setStart] = useState(() => localDateTime(new Date(Date.now() + 30 * 60_000)));
  const [end, setEnd] = useState(() => localDateTime(new Date(Date.now() + 90 * 60_000)));
  const input = scheduledMeetingInput(title, start, end);
  const submitting = useRef(false);
  const code = schedule.error instanceof ApiError ? schedule.error.code : '';
  const error = code === 'meeting_no_responses' ? copy.noResponders
    : code === 'meeting_audience_limit' ? copy.maxAudience
    : code === 'meeting_exists' ? copy.alreadyScheduled
    : code === 'validation_failed' ? copy.invalidTime : t('saveFailed');

  return <Card className="gap-4 p-4">
    <p className="text-body-secondary text-ink-2">{copy.scheduleHint}</p>
    <form className="grid gap-3" onSubmit={event => {
      event.preventDefault();
      if (!input || submitting.current) return;
      submitting.current = true;
      schedule.mutate(input, {
        onSuccess: (meeting) => onCreated(meeting.id),
        onSettled: () => { submitting.current = false; },
      });
    }}>
      <label className="grid gap-1 text-caption text-ink-2">{t('pulseCalendarTitle')}
        <input className={inputClass} value={title} required maxLength={200} disabled={schedule.isPending}
          onChange={event => setTitle(event.target.value)} />
      </label>
      <label className="grid gap-1 text-caption text-ink-2">{t('pulseCalendarStart')}
        <input type="datetime-local" className={inputClass} value={start} required disabled={schedule.isPending}
          onChange={event => setStart(event.target.value)} />
      </label>
      <label className="grid gap-1 text-caption text-ink-2">{t('pulseCalendarEnd')}
        <input type="datetime-local" className={inputClass} value={end} required disabled={schedule.isPending}
          onChange={event => setEnd(event.target.value)} />
      </label>
      {schedule.isError ? <FieldError>{error}</FieldError> : null}
      {!input && title.trim() ? <FieldError>{copy.invalidTime}</FieldError> : null}
      <div className="flex flex-wrap justify-between gap-2">
        <SecondaryButton onClick={onClose} disabled={schedule.isPending}>{t('cancel')}</SecondaryButton>
        <PrimaryButton type="submit" progress={schedule.isPending} disabled={!input}>{copy.schedule}</PrimaryButton>
      </div>
    </form>
  </Card>;
}
