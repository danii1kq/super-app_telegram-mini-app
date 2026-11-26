import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { localInput, parseLocalInput, type WorkEventDraft } from '../calendar';
import { useCreateDayEvent, useUpdateDayEvent } from '../mutations';
import type { DayEvent } from '../api';
import { ApiError } from '@/shared/api/client';
import { Banner, Card, PrimaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';

export type ForwardDraft = { title: string; date?: string; time?: string; starts_at?: string };

export function EventComposer({ initial, workDraft, forward, reminders = false, dismissing = false, onCreated, onCancel }: {
  initial?: DayEvent; workDraft?: WorkEventDraft; forward?: ForwardDraft & { token: string };
  reminders?: boolean; dismissing?: boolean; onCreated: (start: Date, event: DayEvent) => void; onCancel: () => void;
}) {
  const t = useT();
  const feedback = useFeedback();
  const create = useCreateDayEvent();
  const update = useUpdateDayEvent();
  const original = useRef(initial);
  const sending = useRef(false);
  const [title, setTitle] = useState(initial?.title ?? workDraft?.title ?? forward?.title ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [allDay, setAllDay] = useState(initial?.all_day ?? false);
  const [reminder, setReminder] = useState(initial?.reminder_minutes ?? 0);
  const sourceTask = workDraft?.taskId ?? /^work_task:([1-9][0-9]{0,18})$/.exec(initial?.source_ref ?? '')?.[1];
  const [startValue, setStartValue] = useState(() => forward
    ? forward.starts_at ? localInput(new Date(forward.starts_at)) : `${forward.date ?? ''}T${forward.time ?? ''}`
    : workDraft?.start ?? localInput(initial ? new Date(initial.starts_at) : new Date()));
  const [endValue, setEndValue] = useState(() => forward
    ? forward.starts_at ? localInput(new Date(Date.parse(forward.starts_at) + 3_600_000)) : ''
    : workDraft?.end ?? localInput(initial ? new Date(initial.ends_at) : new Date(Date.now() + 3_600_000)));
  const pending = create.isPending || update.isPending || dismissing;
  const failed = original.current ? update.error : create.error;
  const start = parseLocalInput(startValue);
  const end = parseLocalInput(endValue);
  const canRemind = Boolean(start && start.getTime() > Date.now());
  const validTimes = start && end && end.getTime() - start.getTime() >= 60_000 && end.getTime() - start.getTime() <= 30 * 86_400_000;
  const inputClass = 'h-12 min-w-0 w-full rounded-xl bg-neutral-soft/60 px-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent';
  const [forwardDate = '', forwardClock = ''] = startValue.split('T');
  const changeForwardStart = (date: string, clock: string) => {
    const value = `${date}T${clock}`;
    const start = parseLocalInput(value);
    setStartValue(value);
    if (start && !endValue) setEndValue(localInput(new Date(start.getTime() + 3_600_000)));
  };

  const submit = () => {
    if (!title.trim() || !start || !end || !validTimes || pending || sending.current) return;
    sending.current = true;
    const body = {
      title: title.trim(), starts_at: start.toISOString(), ends_at: end.toISOString(), location: location.trim(), all_day: allDay,
      reminder_minutes: reminders ? canRemind ? reminder : 0 : undefined,
      work_task_id: workDraft?.taskId,
      forward_token: forward?.token,
    };
    const options = {
      onSuccess: (event: DayEvent) => { feedback(t(original.current ? 'dayEventUpdated' : 'dayEventCreated')); onCreated(start, event); },
      onSettled: () => { sending.current = false; },
    };
    if (original.current) update.mutate({ ...body, id: original.current.id, version: original.current.version ?? 0 }, options);
    else create.mutate(body, options);
  };

  return (
    <Card className="gap-3 p-3">
      <p className="text-caption text-ink-2">{t('dayPrivateHint')}</p>
      <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayTitle')}
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} disabled={pending} className={inputClass} />
      </label>
      {forward ? <fieldset className="grid min-w-0 grid-cols-2 gap-2" disabled={pending}>
        <legend className="pb-1 text-caption text-ink-2">{t('dayStarts')}</legend>
        <input type="date" aria-label={t('dayForwardDate')} value={forwardDate} className={inputClass}
          onChange={event => changeForwardStart(event.target.value, forwardClock)} />
        <input type="time" aria-label={t('dayForwardTime')} value={forwardClock} className={inputClass}
          onChange={event => changeForwardStart(forwardDate, event.target.value)} />
      </fieldset> : <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayStarts')}
        <input type="datetime-local" value={startValue} onChange={(event) => setStartValue(event.target.value)} disabled={pending} className={inputClass} />
      </label>}
      <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayEnds')}
        <input type="datetime-local" value={endValue} onChange={(event) => setEndValue(event.target.value)} disabled={pending} className={inputClass} />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayLocation')}
        <input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={200} disabled={pending} className={inputClass} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-body-secondary text-ink"><input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} disabled={pending} className="size-5 accent-accent" />{t('dayAllDay')}</label>
      {sourceTask ? <Link to={'/apps/work/task/' + sourceTask} className="flex min-h-11 items-center self-start text-body-secondary text-accent underline">
        {t('dayOpenWorkTask')}
      </Link> : null}
      {reminders && canRemind ? <label className="flex flex-col gap-1 text-caption text-ink-2">{t('dayReminder')}
        <select value={reminder} onChange={event => setReminder(Number(event.target.value))} disabled={pending} className={inputClass}>
          <option value={0}>{t('dayReminderOff')}</option>
          <option value={15}>{t('dayReminder15')}</option>
          <option value={60}>{t('dayReminder60')}</option>
        </select>
      </label> : null}
      {reminders && canRemind && reminder > 0 ? <p className="text-caption text-ink-2">{t('dayReminderBotHint')}</p> : null}
      {!validTimes ? <p role="alert" className="text-caption text-danger">{t('dayInvalidTimes')}</p> : null}
      {failed ? <Banner tone="danger" icon="error" title={t(failed instanceof ApiError && failed.code === 'day_event_changed' ? 'dayEventChanged' : original.current ? 'saveFailed' : 'dayCreateFailedCheck')} /> : null}
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" onClick={onCancel} disabled={pending} className="min-h-11 px-2 text-body-secondary text-ink-2 disabled:opacity-50">{t('cancel')}</button>
        <PrimaryButton onClick={submit} disabled={!title.trim() || !validTimes} progress={pending}>{t(original.current ? 'save' : 'dayCreate')}</PrimaryButton>
      </div>
    </Card>
  );
}
