import { useEffect, useRef, useState } from 'react';
import { useDayEvents } from '../api';
import { addDays, localDayKey, parseLocalInput } from '../calendar';
import { availableMeetingSlots, type MeetingSlot } from '../meetingSlots';
import { useI18n } from '@/shared/i18n';
import { formatMonthDay, formatTime } from '@/shared/i18n/date';
import { BackButton } from '@/shared/telegram/hooks';
import { useNow } from '@/shared/useNow';
import { Banner, Icon, PrimaryButton, Skeleton } from '@/shared/ui';

export default function MeetingSlots({ selected, onClose, onContinue }: {
  selected: Date; onClose: () => void; onContinue: (slots: MeetingSlot[]) => void;
}) {
  const { lang, t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [range, setRange] = useState({ from: '09:00', to: '21:00', minutes: 60 });
  const [chosen, setChosen] = useState<string[]>([]);
  const now = useNow(15_000);
  const start = new Date(selected);
  start.setHours(0, 0, 0, 0);
  const day = localDayKey(start);
  const end = addDays(start, 1);
  const events = useDayEvents(start.toISOString(), end.toISOString(), end.getTime() > now, { refetchOnMount: 'always' });
  const from = parseLocalInput(day + 'T' + range.from);
  const to = parseLocalInput(day + 'T' + range.to);
  const invalid = !from || !to || from >= to;
  const slots = !invalid && events.isSuccess ? availableMeetingSlots(day, range.from, range.to, range.minutes, events.data, now) : [];
  const selectedSlots = slots.filter(slot => chosen.includes(slot.starts_at));
  function change(patch: Partial<typeof range>) {
    setRange(value => ({ ...value, ...patch }));
    setChosen([]);
  }

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    return () => modal.close();
  }, []);

  return <dialog ref={dialog} className="report-sheet motion-dialog" data-no-pull-refresh aria-labelledby="meeting-slots-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <BackButton onClick={onClose} />
    <div className="motion-dialog-content flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="meeting-slots-title" className="text-headline-md text-ink">{t('dayFindMeeting')}</h2>
        <button type="button" onClick={onClose} aria-label={t('close')} className="grid size-11 shrink-0 place-items-center"><Icon name="close" /></button>
      </div>
      <p className="text-body-secondary">{formatMonthDay(selected, lang)} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1">{t('pulseCalendarStart')}<input className="min-h-11 rounded-lg border border-line bg-page px-2" type="time" value={range.from} onChange={event => change({ from: event.target.value })} /></label>
        <label className="flex min-w-0 flex-col gap-1">{t('pulseCalendarEnd')}<input className="min-h-11 rounded-lg border border-line bg-page px-2" type="time" value={range.to} onChange={event => change({ to: event.target.value })} /></label>
      </div>
      <label className="flex items-center justify-between gap-2">{t('dayMeetingDuration')}
        <select className="min-h-11 rounded-lg border border-line bg-page px-2" value={range.minutes}
          onChange={event => change({ minutes: Number(event.target.value) })}>
          {[30, 60, 90].map(minutes => <option key={minutes} value={minutes}>{minutes} {t('minutesShort')}</option>)}
        </select>
      </label>
      {events.isLoading && <Skeleton className="h-24 rounded-xl" />}
      {events.isError && <Banner tone="danger" icon="error" title={t('dayUnavailable')}
        action={<button type="button" onClick={() => void events.refetch()}>{t('retry')}</button>} />}
      {invalid && <p role="alert">{t('pulseCalendarInvalid')}</p>}
      {!invalid && !events.isLoading && !events.isError && <p>{t(slots.length < 2 ? 'dayMeetingNoSlots' : 'dayMeetingChoose')}</p>}
      {slots.length >= 2 && <div className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto">
        {slots.map(slot => {
          const checked = chosen.includes(slot.starts_at);
          return <button type="button" key={slot.starts_at} aria-pressed={checked}
            disabled={!checked && selectedSlots.length >= 3}
            onClick={() => setChosen(current => checked ? current.filter(value => value !== slot.starts_at) : [...current, slot.starts_at])}
            className="min-h-11 rounded-lg border border-line px-1 text-caption aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:opacity-50">
            {formatTime(slot.starts_at, lang)}–{formatTime(slot.ends_at, lang)}
          </button>;
        })}
      </div>}
      <PrimaryButton disabled={selectedSlots.length < 2 || events.isFetching} onClick={() => onContinue(selectedSlots)}>{t('dayMeetingContinue')}</PrimaryButton>
    </div>
  </dialog>;
}
