import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDayEvents, useDayStatus, useWeather, type DayEvent } from '../api';
import { addDays, eventsOnDay, localDayKey, sortEvents } from '../calendar';
import { useConnectDay, useDisconnectDay } from '../mutations';
import { EventComposer } from './EventComposer';
import { DayWeather, loadWeatherCity } from './WeatherPicker';
import { TimetableImporter } from './TimetableImporter';
import { EventEditor } from './EventEditor';
import { MonthGrid } from '../MonthGrid';
import { AppHeader, Banner, Icon, PrimaryButton, Screen, Skeleton } from '@/shared/ui';
import { useT, useI18n } from '@/shared/i18n';
import { formatMonthDay, formatTime, localeOf } from '@/shared/i18n/date';
import { useSession } from '@/app/session';
import { useFeedback } from '@/shared/ui/toast';
import { showConfirm } from '@/shared/telegram/sdk';

/** One event row: time on the left, the event on the right. */
function EventRow({ event, onOpen }: { event: DayEvent; onOpen: () => void }) {
  const t = useT();
  const { lang } = useI18n();
  const now = Date.now();
  const running = Date.parse(event.starts_at) <= now && Date.parse(event.ends_at) > now;
  const startTime = formatTime(event.starts_at, lang);
  const endTime = formatTime(event.ends_at, lang);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="motion-tap flex min-h-17 w-full items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-2.5 text-left hover:border-accent/40 focus-visible:outline-2 focus-visible:outline-accent active:bg-surface-2"
    >
      <span className="flex w-14 shrink-0 flex-col items-start justify-center gap-0.5 tabular-nums">
        {event.all_day ? (
          <span className="text-xs font-semibold leading-tight text-ink-2">{t('dayAllDay')}</span>
        ) : (
          <>
            <time dateTime={event.starts_at} className="text-sm font-bold text-ink">{startTime}</time>
            <time dateTime={event.ends_at} className="text-xs text-ink-2">{endTime}</time>
          </>
        )}
      </span>
      <span className={`min-w-0 flex-1 border-l-2 pl-2.5 ${running ? 'border-accent' : 'border-line'}`}>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-words text-body-secondary-strong text-ink [overflow-wrap:anywhere]">{event.title}</span>
          {running ? <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">{t('dayNow')}</span> : null}
        </span>
        {event.location ? <span className="mt-0.5 block break-words text-caption text-ink-2 [overflow-wrap:anywhere]">{event.location}</span> : null}
      </span>
      <Icon name="chevron_right" size={18} className="shrink-0 text-hint" />
    </button>
  );
}

export function DayHomePage() {
  const t = useT();
  const { lang } = useI18n();
  const feedback = useFeedback();
  const { status: session } = useSession();
  const ready = session === 'ready';
  const status = useDayStatus(ready);
  const connect = useConnectDay();
  const disconnect = useDisconnectDay();

  const [selected, setSelected] = useState(() => new Date());
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [gridOpen, setGridOpen] = useState(true);
  const [composing, setComposing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [weatherCity] = useState(loadWeatherCity);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);

  // The window covers the visible grid plus a margin, and stays inside the
  // server limit of two months: a wider range is refused, and a refused range
  // would leave the grid without dots.
  const windowStart = useMemo(() => new Date(month.getFullYear(), month.getMonth(), 1), [month]);
  const windowEnd = useMemo(() => new Date(month.getFullYear(), month.getMonth() + 2, 0, 23, 59, 59), [month]);

  const linked = status.data?.linked === true;
  const events = useDayEvents(windowStart.toISOString(), windowEnd.toISOString(), ready && linked);
  const weather = useWeather(weatherCity, Intl.DateTimeFormat().resolvedOptions().timeZone, ready);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const event of events.data ?? []) {
      // A multi-day event marks every day it touches.
      const from = new Date(Date.parse(event.starts_at));
      const to = new Date(Date.parse(event.ends_at) - 1);
      for (let day = new Date(from.getFullYear(), from.getMonth(), from.getDate()); day <= to; day = addDays(day, 1)) {
        const key = localDayKey(day);
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return map;
  }, [events.data]);

  const dayEvents = useMemo(
    () => eventsOnDay(sortEvents(events.data ?? []), selected),
    [events.data, selected],
  );

  const refresh = () => {
    void status.refetch();
    if (linked) void events.refetch();
    if (weatherCity) void weather.refetch();
  };

  const unlink = async () => {
    if (confirmingDisconnect || disconnect.isPending) return;
    setConfirmingDisconnect(true);
    try {
      if (await showConfirm(t('dayDisconnectConfirm'))) {
        disconnect.mutate(undefined, {
          onSuccess: () => { setComposing(false); feedback(t('dayDisconnectDone')); },
          onError: () => feedback(t('saveFailed'), 'error'),
        });
      }
    } finally {
      setConfirmingDisconnect(false);
    }
  };

  const selectDay = (date: Date) => {
    setSelected(date);
    // Tapping a grey day from a neighbouring month moves the grid to that month.
    if (date.getMonth() !== month.getMonth()) {
      setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    }
  };

  const goToday = () => {
    const now = new Date();
    setSelected(now);
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
  };

  if (importing) {
    return (
      <Screen header={<AppHeader title={t('dayImport')} onBack={() => setImporting(false)} leadingIcon="document_scanner" />} bottomSpace reading>
        <TimetableImporter week={selected} available={status.data?.import_available === true} onClose={() => setImporting(false)} />
      </Screen>
    );
  }
  if (editing) {
    return (
      <Screen header={<AppHeader title={t('dayEventDetails')} onBack={() => setEditing(null)} leadingIcon="event" />} bottomSpace reading>
        <EventEditor
          id={editing}
          onClose={() => setEditing(null)}
          onSaved={(date) => { setEditing(null); setSelected(date); setMonth(new Date(date.getFullYear(), date.getMonth(), 1)); }}
        />
      </Screen>
    );
  }
  if (composing) {
    return (
      <Screen header={<AppHeader title={t('dayCreate')} onBack={() => setComposing(false)} leadingIcon="event" />} bottomSpace reading>
        <div className="pt-3">
          <EventComposer
            onCancel={() => setComposing(false)}
            onCreated={(date) => { setComposing(false); setSelected(date); setMonth(new Date(date.getFullYear(), date.getMonth(), 1)); }}
          />
        </div>
      </Screen>
    );
  }

  return (
    <Screen
      header={
        <AppHeader
          title="SruDay"
          leadingIcon="calendar_month"
          trailing={
            <>
              {weatherCity ? <Link to="/calendar/weather" aria-label={t('dayWeatherDetails')}><DayWeather date={selected} days={weather.data} loading={weather.isLoading} /></Link> : null}
            </>
          }
        />
      }
      bottomSpace
    >
      <div className="day-home mx-auto flex w-full max-w-[1160px] flex-col gap-3 pt-3 md:pt-5">
        {session === 'outside' ? <Banner tone="warning" icon="info" title={t('openInTelegram')} /> : null}
        {ready && !weatherCity ? (
          <Link
            to="/profile#weather"
            className="motion-tap flex min-h-12 items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-1.5 text-body-secondary-strong text-ink hover:border-accent/40 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><Icon name="partly_cloudy_day" size={19} /></span>
            <span className="min-w-0 flex-1">{t('dayWeatherSetup')}</span>
            <Icon name="chevron_right" size={18} className="text-hint" />
          </Link>
        ) : null}
        {weather.isError ? <Banner tone="warning" icon="cloud_off" title={t('dayWeatherUnavailable')} action={<button type="button" onClick={() => void weather.refetch()} className="min-h-11">{t('retry')}</button>} /> : null}
        {ready && status.isPending ? <Skeleton className="h-72 w-full" /> : null}
        {status.isError ? <Banner tone="danger" icon="error" title={t('dayUnavailable')} action={<button type="button" onClick={refresh} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
        {status.data?.configured === false ? <Banner tone="info" icon="link_off" title={t('daySetupUnavailable')} /> : null}
        {status.data?.configured && !linked ? (
          <>
            <Banner tone="info" icon="link" title={t('dayNotLinked')}>{t('dayNotLinkedText')}</Banner>
            <PrimaryButton full progress={connect.isPending} disabled={!ready} onClick={() => connect.mutate(undefined, { onSuccess: () => feedback(t('dayConnectDone')) })}>
              {t('dayConnect')}
            </PrimaryButton>
          </>
        ) : null}
        {connect.isError ? <Banner tone="danger" icon="error" title={t('dayConnectFailed')} /> : null}

        <section aria-label={t('calendar')} className="overflow-hidden rounded-[22px] border border-line bg-surface shadow-sm shadow-ink/5">
          <div className="flex items-center gap-2 bg-surface-2 px-3 py-2.5 sm:px-4">
            <button
              type="button"
              onClick={() => setGridOpen((open) => !open)}
              aria-expanded={gridOpen}
              className="motion-tap flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:bg-surface/60"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-accent-soft text-accent">
                <Icon name="event" size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold leading-tight tracking-tight text-ink first-letter:uppercase">{formatMonthDay(selected, lang)}</span>
                <span className="mt-0.5 block text-xs leading-tight text-ink-2 first-letter:uppercase">{new Intl.DateTimeFormat(localeOf(lang), { weekday: 'long' }).format(selected)}</span>
              </span>
              <Icon name={gridOpen ? 'expand_less' : 'expand_more'} size={20} className="shrink-0 text-ink-2" />
            </button>
            <button type="button" onClick={goToday} className="motion-tap flex min-h-11 shrink-0 items-center rounded-xl border border-control-line bg-surface px-3 text-body-secondary-strong text-accent hover:border-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:bg-accent-soft">
              {t('dayToday')}
            </button>
          </div>

        <div className="day-home-panes flex min-w-0 flex-col gap-3 md:gap-5" data-grid-open={gridOpen}>
          {gridOpen && <div className="min-w-0">
            <MonthGrid month={month} selected={selected} counts={counts} onSelectDay={selectDay} onMonthChange={setMonth} />
          </div>}
          <div className="flex min-w-0 flex-col gap-3">

            {linked ? (
              <div className="flex gap-2">
                <PrimaryButton full onClick={() => setComposing(true)}>
                  <Icon name="add" size={18} />
                  {t('dayCreate')}
                </PrimaryButton>
                <button
                  type="button"
                  onClick={() => setImporting(true)}
                  aria-label={t('dayImport')}
                  className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-line/70 bg-surface text-accent active:bg-accent-soft"
                >
                  <Icon name="document_scanner" size={22} />
                </button>
              </div>
            ) : null}

            {events.isLoading ? <><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></> : null}
            {events.isError ? <Banner tone="danger" icon="error" title={t('dayUnavailable')} action={<button type="button" onClick={() => void events.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}

            {!events.isLoading && !events.isError ? (
              dayEvents.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {dayEvents.map((event) => <EventRow key={`${event.id}:${event.starts_at}`} event={event} onOpen={() => setEditing(event.id)} />)}
                </div>
              ) : (
                <div className="flex min-h-16 items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-2.5 text-body-secondary font-medium text-ink-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-neutral-soft text-ink-2"><Icon name="event_available" size={20} /></span>
                  <span className="min-w-0">{t(linked ? 'dayNoEvents' : 'dayConnectToSee')}</span>
                </div>
              )
            ) : null}
          </div>
        </div>
        </section>

        {linked && !status.data?.builtin ? (
          <button type="button" disabled={confirmingDisconnect || disconnect.isPending} onClick={() => void unlink()} className="min-h-11 px-4 text-body-secondary text-ink-2 disabled:opacity-50">
            {t('dayDisconnect')}
          </button>
        ) : null}
      </div>
    </Screen>
  );
}
