import { useEffect, useRef, useState } from 'react';
import { useConfirmTimetable, useReadTimetable, type TimetableItem } from '../mutations';
import { localDayKey, localInput, parseLocalInput, startOfWeek } from '../calendar';
import { ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { Banner, Card, Icon, PrimaryButton, Segmented } from '@/shared/ui';

const inputClass = 'h-12 w-full min-w-0 rounded-xl bg-neutral-soft/60 px-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent disabled:opacity-60';
const copy = {
  ru: { onlyWeek: 'Только эта неделя', weekly: 'Повторять еженедельно', semesterEnd: 'Конец семестра', until: 'Расписание до {date} включительно', lessons: 'Занятий: {count}', save: 'Сохранить расписание', saved: 'Расписание сохранено', select: 'Выбрать занятие', countError: 'Выберите хотя бы одно занятие', endError: 'Конец семестра не может быть раньше первого занятия', timezone: 'Время повторяется в часовом поясе {zone}' },
  kk: { onlyWeek: 'Тек осы апта', weekly: 'Апта сайын қайталау', semesterEnd: 'Семестрдің соңы', until: 'Кесте {date} күніне дейін, сол күнді қоса', lessons: 'Сабақ саны: {count}', save: 'Кестені сақтау', saved: 'Кесте сақталды', select: 'Сабақты таңдау', countError: 'Кемінде бір сабақты таңдаңыз', endError: 'Семестрдің соңы алғашқы сабақтан ерте болмауы керек', timezone: 'Уақыт {zone} уақыт белдеуінде қайталанады' },
  en: { onlyWeek: 'This week only', weekly: 'Repeat weekly', semesterEnd: 'End of semester', until: 'Schedule through {date}, inclusive', lessons: 'Classes: {count}', save: 'Save timetable', saved: 'Timetable saved', select: 'Select class', countError: 'Select at least one class', endError: 'The semester cannot end before the first class', timezone: 'Times repeat in the {zone} timezone' },
} as const;

type Draft = TimetableItem & { selected: boolean; titleValue: string; startValue: string; endValue: string; locationValue: string };

function timetableCount(items: Draft[], repeat: boolean, lastDate: string): number {
  if (!repeat) return items.filter(item => item.selected).length;
  const end = parseLocalInput(`${lastDate}T12:00`);
  if (!end) return 0;
  let count = 0;
  for (const item of items.filter(item => item.selected)) {
    const start = parseLocalInput(item.startValue);
    if (!start) continue;
    const first = new Date(start); first.setHours(0, 0, 0, 0);
    for (let date = first; date <= end; date.setDate(date.getDate() + 7)) count += 1;
  }
  return count;
}

function TimetableRow({ item, disabled, onChange }: { item: Draft; disabled: boolean; onChange: (patch: Partial<Draft>) => void }) {
  const { t, lang } = useI18n();
  const text = copy[lang];
  const start = parseLocalInput(item.startValue);
  const end = parseLocalInput(item.endValue);
  const valid = item.titleValue.trim() && start && end && end.getTime() - start.getTime() >= 60_000 && end.getTime() - start.getTime() <= 30 * 86_400_000;
  return <Card className="gap-3 p-3" data-selected={item.selected}>
    <label className="flex min-h-11 items-center gap-2 text-body-strong text-ink">
      <input type="checkbox" aria-label={`${text.select}: ${item.titleValue}`} checked={item.selected} disabled={disabled} onChange={event => onChange({ selected: event.target.checked })} className="size-5 accent-accent" />
      <span className="min-w-0 flex-1 break-words">{item.titleValue || t('dayTitle')}</span>
    </label>
    {item.uncertain ? <Banner tone="warning" icon="help" title={t('dayImportUncertain')} /> : null}
    <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayTitle')}<input value={item.titleValue} onChange={event => onChange({ titleValue: event.target.value })} maxLength={200} disabled={disabled} className={inputClass} /></label>
    <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayStarts')}<input type="datetime-local" value={item.startValue} onChange={event => onChange({ startValue: event.target.value })} disabled={disabled} className={inputClass} /></label>
    <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayEnds')}<input type="datetime-local" value={item.endValue} onChange={event => onChange({ endValue: event.target.value })} disabled={disabled} className={inputClass} /></label>
    <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayLocation')}<input value={item.locationValue} onChange={event => onChange({ locationValue: event.target.value })} maxLength={200} disabled={disabled} className={inputClass} /></label>
    {item.selected && !valid ? <p role="alert" className="text-caption text-danger">{t('dayInvalidTimes')}</p> : null}
  </Card>;
}

export function TimetableImporter({ week, available, onClose }: { week: Date; available: boolean; onClose: () => void }) {
  const { t, lang } = useI18n();
  const text = copy[lang];
  const read = useReadTimetable();
  const confirm = useConfirmTimetable();
  const sending = useRef(false);
  const clientId = useRef(globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
  const [weekValue, setWeek] = useState(() => localDayKey(startOfWeek(week)));
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [consent, setConsent] = useState(false);
  const [items, setItems] = useState<Draft[] | null>(null);
  const [fileError, setFileError] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [lastDate, setLastDate] = useState('');
  const [saved, setSaved] = useState(false);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const weekDate = parseLocalInput(`${weekValue}T00:00`);
  const validWeek = weekDate?.getDay() === 1;
  const selected = items?.filter(item => item.selected) ?? [];
  const validItems = selected.every(item => {
    const start = parseLocalInput(item.startValue), end = parseLocalInput(item.endValue);
    return item.titleValue.trim() && start && end && end.getTime() - start.getTime() >= 60_000 && end.getTime() - start.getTime() <= 30 * 86_400_000;
  });
  const firstDate = selected.length ? Math.min(...selected.map(item => parseLocalInput(item.startValue)?.getTime() ?? Infinity)) : Infinity;
  const validEnd = !repeat || Boolean(parseLocalInput(`${lastDate}T12:00`) && Number.isFinite(firstDate) && parseLocalInput(`${lastDate}T23:59`)!.getTime() >= firstDate);
  const count = timetableCount(items ?? [], repeat, lastDate);

  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const recognize = () => {
    if (!file || !consent || !validWeek || !available || sending.current) return;
    sending.current = true;
    read.mutate({ file, week: weekValue, timezone }, {
      onSuccess: result => setItems(result.items.map(item => ({ ...item, selected: true, titleValue: item.title, locationValue: item.location,
        startValue: item.starts_at ? localInput(new Date(item.starts_at)) : '', endValue: item.ends_at ? localInput(new Date(item.ends_at)) : '' }))),
      onSettled: () => { sending.current = false; },
    });
  };

  const save = () => {
    if (!items || !selected.length || !validItems || !validEnd || confirm.isPending || sending.current) return;
    sending.current = true;
    confirm.mutate({ client_id: clientId.current, timezone, repeat, last_date: repeat ? lastDate : weekValue,
      items: selected.map(item => ({ title: item.titleValue.trim(), location: item.locationValue.trim(),
        starts_at: parseLocalInput(item.startValue)!.toISOString(), ends_at: parseLocalInput(item.endValue)!.toISOString() })) }, {
      onSuccess: () => setSaved(true),
      onSettled: () => { sending.current = false; },
    });
  };

  if (items !== null) return <div className="flex flex-col gap-3 py-3">
    <p className="text-caption text-ink-2">{t('dayImportHint')}</p>
    {items.length === 0 ? <Banner tone="info" icon="event_busy" title={t('dayImportEmpty')} /> : items.map((item, index) => <TimetableRow key={index} item={item} disabled={confirm.isPending || saved} onChange={patch => setItems(current => current?.map((row, i) => i === index ? { ...row, ...patch } : row) ?? null)} />)}
    {items.length ? <Card className="gap-3 p-3">
      <Segmented value={repeat ? 'weekly' : 'week'} onChange={value => setRepeat(value === 'weekly')} options={[{ value: 'week', label: text.onlyWeek }, { value: 'weekly', label: text.weekly }]} />
      {repeat ? <label className="flex flex-col gap-1 text-caption text-ink-2">{text.semesterEnd}<input type="date" value={lastDate} min={weekValue} onChange={event => setLastDate(event.target.value)} disabled={confirm.isPending || saved} className={inputClass} /></label> : null}
      {repeat && lastDate ? <p className="text-body-secondary-strong text-ink">{text.until.replace('{date}', lastDate)}</p> : null}
      <p className="text-body-secondary text-ink-2">{text.lessons.replace('{count}', String(count))}</p>
      <p className="text-caption text-ink-2">{text.timezone.replace('{zone}', timezone)}</p>
      {!selected.length ? <p role="alert" className="text-caption text-danger">{text.countError}</p> : null}
      {repeat && !validEnd ? <p role="alert" className="text-caption text-danger">{text.endError}</p> : null}
      {confirm.isError ? <Banner tone="danger" icon="error" title={t('dayCreateFailedCheck')} /> : null}
      <PrimaryButton full onClick={save} disabled={!selected.length || !validItems || !validEnd || saved} progress={confirm.isPending}>{saved ? text.saved : text.save}</PrimaryButton>
    </Card> : null}
    <button type="button" onClick={onClose} className="min-h-12 rounded-xl bg-surface px-3 text-body-strong text-accent"><Icon name="calendar_month" size={20} /> {t('dayBackCalendar')}</button>
  </div>;

  return <Card className="mt-3 gap-3 p-3">
    <p className="text-caption text-ink-2">{t('dayImportHint')}</p>
    {!available ? <Banner tone="info" icon="info" title={t('dayImportNoKey')} /> : null}
    <label className="flex min-w-0 flex-col gap-1 text-caption text-ink-2">{t('dayImportWeek')}<input type="date" value={weekValue} onChange={event => setWeek(event.target.value)} disabled={read.isPending} className={inputClass} /></label>
    {!validWeek ? <p role="alert" className="text-caption text-danger">{t('dayImportWeek')}</p> : null}
    <label className="flex min-w-0 flex-col gap-2 text-caption text-ink-2">{t('dayImportPhoto')}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={read.isPending} onChange={event => {
      const next = event.target.files?.[0] ?? null;
      setFile(next); setFileError(Boolean(next && (!next.size || next.size > 10 * 1024 * 1024))); setConsent(false);
    }} className="min-h-12 w-full rounded-xl bg-surface px-3 py-2 text-body text-ink" /></label>
    {fileError ? <p role="alert" className="text-caption text-danger">{t('dayImportLimit')}</p> : null}
    {preview ? <img src={preview} alt="" className="max-h-72 rounded-xl object-contain" /> : null}
    <label className="flex min-h-11 items-start gap-2 py-2 text-caption text-ink"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} disabled={read.isPending || !file} className="mt-0.5 size-5 accent-accent" /><span>{t('dayImportConsent')}</span></label>
    {read.isError ? <Banner tone="danger" icon="error" title={read.error instanceof ApiError && read.error.retryAt !== undefined ? read.error.message :
      t(read.error instanceof ApiError && read.error.code === 'import_busy' ? 'dayImportBusy' : read.error instanceof ApiError && read.error.code === 'import_rate_limit' ? 'dayImportRate' : 'dayImportFailed')} /> : null}
    <PrimaryButton full onClick={recognize} disabled={!file || fileError || !consent || !validWeek || !available} progress={read.isPending}>{t('dayImportRecognize')}</PrimaryButton>
    <button type="button" onClick={onClose} className="min-h-12 rounded-xl bg-surface px-3 text-body-strong text-accent"><Icon name="calendar_month" size={20} /> {t('dayBackCalendar')}</button>
  </Card>;
}
