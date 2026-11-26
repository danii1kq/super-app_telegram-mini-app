import { useState } from 'react';
import { useI18n } from '@/shared/i18n';
import { Hairline, Icon, PrimaryButton, Switch } from '@/shared/ui';
import type { QuietHours } from './ActivityPage';

export type QuietHoursInput = { enabled: boolean; start?: number; end?: number };
const labels = {
  ru: { title: 'Тихие часы', start: 'С', end: 'До', hint: 'После паузы бот пришлёт одну сводку по непрочитанным ответам.' },
  kk: { title: 'Тыныш сағаттар', start: 'Басталуы', end: 'Аяқталуы', hint: 'Үзілістен кейін бот оқылмаған жауаптар туралы бір хабарлама жібереді.' },
  en: { title: 'Quiet hours', start: 'From', end: 'Until', hint: 'After the pause, the bot sends one summary of unread replies.' },
};

function format(value: number) {
  return [Math.floor(value / 60), value % 60].map(part => String(part).padStart(2, '0')).join(':');
}

function minutes(value: string) {
  const [hour = 0, minute = 0] = value.split(':').map(Number);
  return hour * 60 + minute;
}

export function QuietHoursFields({ value, pending, save }: { value: QuietHours; pending: boolean; save: (input: QuietHoursInput) => void }) {
  const { lang, t } = useI18n();
  const copy = labels[lang];
  const [enabled, setEnabled] = useState(value.enabled);
  const [start, setStart] = useState(() => format(value.start ?? 22 * 60));
  const [end, setEnd] = useState(() => format(value.end ?? 8 * 60));
  const dirty = enabled !== value.enabled || enabled && (minutes(start) !== value.start || minutes(end) !== value.end);
  const valid = !enabled || start && end && start !== end;
  const field = 'h-11 min-w-0 w-full rounded-xl bg-neutral-soft px-2 text-body text-ink';
  return <>
    <Hairline />
    <form className="grid gap-3 p-4" onSubmit={event => {
      event.preventDefault();
      if (dirty && valid && !pending) save(enabled ? { enabled, start: minutes(start), end: minutes(end) } : { enabled });
    }}>
      <div className="flex min-h-11 items-center gap-3">
        <Icon name="schedule" className="text-accent" />
        <h3 className="min-w-0 flex-1 text-body-strong text-ink">{copy.title}</h3>
        <Switch checked={enabled} label={copy.title} onChange={next => { if (!pending) setEnabled(next); }} />
      </div>
      {enabled && <>
        <p className="text-caption text-ink-2">{copy.hint}</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-caption text-ink-2">{copy.start}
            <input type="time" value={start} required disabled={pending} onChange={event => setStart(event.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-caption text-ink-2">{copy.end}
            <input type="time" value={end} required disabled={pending} onChange={event => setEnd(event.target.value)} className={field} />
          </label>
        </div>
        <p className="text-caption text-ink-2">{t('timezone')} · {value.timezone}</p>
      </>}
      {dirty && <PrimaryButton type="submit" full disabled={!valid} progress={pending}>{t('save')}</PrimaryButton>}
    </form>
  </>;
}
