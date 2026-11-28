import { Icon, SecondaryButton } from '@/shared/ui';
import { useI18n } from '@/shared/i18n';
import { localDateTime } from '../time';
import { timeVoteCopy } from '../timeVoteCopy';

export interface SlotDraft {
  start: string;
  end: string;
}

export function emptySlot(offsetHours: number): SlotDraft {
  const start = new Date(Date.now() + offsetHours * 3_600_000);
  start.setSeconds(0, 0);
  return { start: localDateTime(start), end: localDateTime(new Date(start.getTime() + 3_600_000)) };
}

export function TimeSlotEditor({ slots, onChange, disabled }: {
  slots: SlotDraft[]; onChange: (slots: SlotDraft[]) => void; disabled: boolean;
}) {
  const { lang } = useI18n();
  const copy = timeVoteCopy[lang];
  const update = (index: number, patch: Partial<SlotDraft>) => {
    onChange(slots.map((slot, i) => i === index ? { ...slot, ...patch } : slot));
  };
  return <section className="grid gap-3" aria-label={copy.voting}>
    <div>
      <h3 className="text-body-secondary-strong text-ink">{copy.voting}</h3>
      <p className="pt-1 text-caption text-ink-2">{copy.chooseHint}</p>
    </div>
    {slots.map((slot, index) => <div className="grid gap-2 rounded-xl bg-neutral-soft/40 p-3" key={index}>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <span className="text-body-secondary-strong text-ink">{copy.slot} {index + 1}</span>
        <button type="button" disabled={disabled} onClick={() => onChange(slots.filter((_, i) => i !== index))}
          aria-label={`${copy.removeSlot} ${index + 1}`} className="flex size-11 items-center justify-center text-danger disabled:opacity-50">
          <Icon name="close" size={20} />
        </button>
      </div>
      <label className="grid gap-1 text-caption text-ink-2">{copy.starts}
        <input type="datetime-local" required disabled={disabled} value={slot.start}
          onChange={event => update(index, { start: event.target.value })}
          className="h-12 min-w-0 w-full rounded-xl bg-surface px-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent" />
      </label>
      <label className="grid gap-1 text-caption text-ink-2">{copy.ends}
        <input type="datetime-local" required disabled={disabled} value={slot.end}
          onChange={event => update(index, { end: event.target.value })}
          className="h-12 min-w-0 w-full rounded-xl bg-surface px-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent" />
      </label>
    </div>)}
    {slots.length < 3 && <SecondaryButton disabled={disabled}
      onClick={() => onChange([...slots, emptySlot(slots.length + 2)])}>
      <Icon name="add" size={20} />{copy.addSlot}
    </SecondaryButton>}
  </section>;
}
