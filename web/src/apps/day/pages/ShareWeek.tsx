import { useEffect, useRef, useState } from 'react';
import { useDayEvents, type DayEvent } from '../api';
import { addDays, localDayKey, startOfWeek } from '../calendar';
import { daysForShare, formatSharedEvent } from '../shareWeek';
import { useI18n } from '@/shared/i18n';
import { localeOf } from '@/shared/i18n/date';
import { BackButton } from '@/shared/telegram/hooks';
import { copyText, openTelegramLink } from '@/shared/telegram/sdk';
import { Banner, Icon, PrimaryButton, SecondaryButton, Skeleton } from '@/shared/ui';

export default function ShareWeek({ selected, onClose }: { selected: Date; onClose: () => void }) {
  const { lang, t } = useI18n();
  const locale = localeOf(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const [monday, setMonday] = useState(() => startOfWeek(selected));
  const [selection, setSelection] = useState<Record<string, boolean>>({});
  const [location, setLocation] = useState(false);
  const [feedback, setFeedback] = useState<'copied' | 'failed'>();
  const events = useDayEvents(monday.toISOString(), addDays(monday, 7).toISOString(), true);
  const groups = daysForShare(events.isSuccess ? events.data : [], monday);
  const selectedEvent = (event: DayEvent) => selection[event.id] ?? Boolean(event.series_id && !event.pulse_meeting_id);
  const setSelected = (items: DayEvent[], checked: boolean) => {
    setFeedback(undefined);
    setSelection(previous => {
      const next = { ...previous };
      for (const item of items) next[item.id] = checked;
      return next;
    });
  };
  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    return () => modal.close();
  }, []);

  const dayLabel = new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'short', day: 'numeric' });
  const dateLabel = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  const range = dateLabel.formatRange(monday, addDays(monday, 6));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const lines = groups.flatMap(({ date, items }) => {
    const chosen = items.filter(selectedEvent);
    return chosen.length ? [dayLabel.format(date), ...chosen.map(event => formatSharedEvent(event, locale, t('dayAllDay'), location)), ''] : [];
  });
  const text = lines.length ? `${t('weekShareSchedule')} · ${range}\n${zone}\n\n${lines.join('\n').trimEnd()}` : '';
  const target = `https://t.me/share/url?${new URLSearchParams({ url: new URL('/', window.location.origin).href, text })}`;
  const tooLong = target.length > 7000;
  const move = (days: number) => {
    setSelection({});
    setFeedback(undefined);
    setMonday(current => addDays(current, days));
  };
  const copy = async () => {
    try { await copyText(text); setFeedback('copied'); }
    catch { setFeedback('failed'); }
  };

  return <dialog ref={dialog} className="report-sheet motion-dialog" data-no-pull-refresh aria-labelledby="week-share-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <BackButton onClick={onClose} />
    <div className="motion-dialog-content flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="week-share-title" className="text-headline-md text-ink">{t('weekShareTitle')}</h2>
        <button type="button" onClick={onClose} aria-label={t('close')} className="grid size-11 shrink-0 place-items-center"><Icon name="close" /></button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => move(-7)} aria-label={t('weekSharePrevious')} className="grid size-11 place-items-center"><Icon name="chevron_left" /></button>
        <span className="text-center text-body-strong">{range}</span>
        <button type="button" onClick={() => move(7)} aria-label={t('weekShareNext')} className="grid size-11 place-items-center"><Icon name="chevron_right" /></button>
      </div>
      {events.isPending && <Skeleton className="h-24 rounded-xl" />}
      {events.isError && <Banner tone="danger" icon="error" title={t('dayUnavailable')}
        action={<button type="button" onClick={() => void events.refetch()}>{t('retry')}</button>} />}
      {events.isSuccess && groups.every(day => !day.items.length) && <p>{t('weekShareEmpty')}</p>}
      <div className="flex max-h-52 flex-col gap-2 overflow-y-auto">
        {groups.filter(day => day.items.length).map(({ date, items }) => <fieldset key={localDayKey(date)} className="rounded-xl border border-line px-3">
          <legend className="px-1 text-caption">{dayLabel.format(date)}</legend>
          <label className="flex min-h-11 items-center gap-2 font-semibold">
            <input type="checkbox" className="accent-accent" checked={items.every(selectedEvent)}
              onChange={event => setSelected(items, event.target.checked)} />{t('weekShareWholeDay')}
          </label>
          {items.map(item => <label key={item.id} className="flex min-h-11 items-center gap-2 border-t border-line">
            <input type="checkbox" className="accent-accent" checked={selectedEvent(item)}
              onChange={event => setSelected([item], event.target.checked)} />
            <span className="break-words">{formatSharedEvent(item, locale, t('dayAllDay'), false)}</span>
          </label>)}
        </fieldset>)}
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="accent-accent" checked={location} onChange={event => { setLocation(event.target.checked); setFeedback(undefined); }} />
        {t('weekShareLocations')}
      </label>
      {text && <label className="flex flex-col gap-1 text-caption">
        {t('weekSharePreview')}
        <textarea readOnly rows={4} value={text} className="w-full rounded-xl border border-line bg-surface p-2 text-body-secondary text-ink" />
      </label>}
      {tooLong && text && <p className="text-caption text-ink-2">{t('weekShareTooLong')}</p>}
      {feedback && <p role="status" className="text-caption">{t(feedback === 'copied' ? 'weekShareCopied' : 'saveFailed')}</p>}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton disabled={!text || tooLong} onClick={() => {
          try { openTelegramLink(target); }
          catch { setFeedback('failed'); }
        }}>{t('weekShareSend')}</PrimaryButton>
        <SecondaryButton disabled={!text} onClick={() => void copy()}>{t('weekShareCopy')}</SecondaryButton>
      </div>
    </div>
  </dialog>;
}
