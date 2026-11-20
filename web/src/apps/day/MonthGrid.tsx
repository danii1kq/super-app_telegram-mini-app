import { useMemo, useRef } from 'react';
import { addDays, localDayKey, startOfWeek } from './calendar';
import { Icon } from '@/shared/ui';
import { useI18n, useT } from '@/shared/i18n';
import { formatMonthDay, formatMonthYear, localeOf } from '@/shared/i18n/date';

/** How many dots a day can show before they collapse into one. */
const MAX_DOTS = 3;

export interface MonthGridProps {
  /** Any date inside the month being shown. */
  month: Date;
  /** The day the list below the grid belongs to. */
  selected: Date;
  /** Local day keys with at least one event, and how many. */
  counts: Map<string, number>;
  onSelectDay: (date: Date) => void;
  onMonthChange: (month: Date) => void;
}

/**
 * The month grid.
 *
 * Seven columns starting on Monday, up to six rows, fixed cell height so the
 * layout never jumps when the month changes. Today is outlined, the selected
 * day is filled, and a day with events carries up to three dots.
 *
 * A horizontal swipe changes the month. The gesture only starts once the finger
 * has moved further sideways than down, so a vertical scroll of the page is
 * never stolen.
 */
export function MonthGrid({ month, selected, counts, onSelectDay, onMonthChange }: MonthGridProps) {
  const t = useT();
  const { lang } = useI18n();
  const touch = useRef<{ x: number; y: number; decided: boolean; horizontal: boolean } | null>(null);

  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = startOfWeek(first);
  const todayKey = localDayKey(new Date());
  const selectedKey = localDayKey(selected);

  // Six rows always: a month that needs five keeps the same height as one that
  // needs six, so switching months does not move the list under the finger.
  const cells = useMemo(
    () => Array.from({ length: 42 }, (_, index) => addDays(gridStart, index)),
    [gridStart.getTime()],
  );

  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(localeOf(lang), { weekday: 'short' });
    // A fixed week starting Monday, so the header never depends on today.
    return Array.from({ length: 7 }, (_, index) => formatter.format(addDays(gridStart, index)));
  }, [lang, gridStart.getTime()]);

  const monthLabel = useMemo(
    () => formatMonthYear(localDayKey(month).slice(0, 7), lang).replace(/\s*г\.?$/i, ''),
    [lang, month.getTime()],
  );

  const shift = (delta: number) => onMonthChange(new Date(month.getFullYear(), month.getMonth() + delta, 1));

  const onTouchStart = (event: React.TouchEvent) => {
    const point = event.touches[0];
    if (!point) return;
    touch.current = { x: point.clientX, y: point.clientY, decided: false, horizontal: false };
  };

  const onTouchMove = (event: React.TouchEvent) => {
    const start = touch.current;
    if (!start || start.decided) return;
    const point = event.touches[0];
    if (!point) return;
    const dx = point.clientX - start.x;
    const dy = point.clientY - start.y;
    // Decide once: sideways means a month change, anything else is a page scroll.
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
    start.decided = true;
    start.horizontal = Math.abs(dx) > Math.abs(dy) * 1.5;
  };

  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start?.horizontal) return;
    const point = event.changedTouches[0];
    if (!point) return;
    const dx = point.clientX - start.x;
    if (Math.abs(dx) < 48) return;
    shift(dx < 0 ? 1 : -1);
  };

  return (
    <div
      className="border-t border-line px-2.5 pb-3 pt-1.5 sm:px-3.5 md:px-4"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <div className="mb-0.5 flex items-center justify-between gap-2 px-0.5">
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label={t('dayPrevMonth')}
          className="motion-tap grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent active:bg-accent-soft"
        >
          <Icon name="chevron_left" size={22} />
        </button>
        <span className="min-w-0 flex-1 text-center text-base font-bold leading-tight tracking-tight text-ink first-letter:uppercase">{monthLabel}</span>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label={t('dayNextMonth')}
          className="motion-tap grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent active:bg-accent-soft"
        >
          <Icon name="chevron_right" size={22} />
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 border-b border-line/70">
        {weekdayLabels.map((label, index) => (
          <span key={`${label}-${index}`} className="px-0.5 pb-1.5 text-center text-xs font-semibold text-ink-2 first-letter:uppercase">
            {label}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7">
        {cells.map((date) => {
          const key = localDayKey(date);
          const outside = date.getMonth() !== month.getMonth();
          const isToday = key === todayKey;
          const isSelected = key === selectedKey;
          const count = counts.get(key) ?? 0;
          const dots = Math.min(count, MAX_DOTS);

          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectDay(date)}
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              aria-label={formatMonthDay(date, lang)}
              className="motion-tap group grid h-11 min-w-0 place-items-center rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            >
              <span
                className={[
                  'relative grid size-9 max-w-full place-items-center rounded-[11px] text-body-secondary tabular-nums',
                  isSelected
                    ? 'bg-btn font-semibold text-btn-text'
                    : isToday
                      ? 'bg-accent-soft font-semibold text-accent'
                      : outside
                        ? 'text-hint group-hover:bg-neutral-soft'
                        : 'text-ink group-hover:bg-accent-soft',
                  isToday ? 'ring-1 ring-accent ring-offset-2 ring-offset-surface' : '',
                  dots > 0 ? 'pb-1.5' : '',
                ].join(' ')}
              >
                {date.getDate()}
                {dots > 0 ? (
                  <span className="absolute inset-x-0 bottom-1 flex h-1 justify-center gap-[3px]" aria-hidden="true">
                    {Array.from({ length: dots }, (_, index) => (
                      <span key={index} className={`size-1 rounded-full ${isSelected ? 'bg-btn-text' : 'bg-accent'}`} />
                    ))}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
