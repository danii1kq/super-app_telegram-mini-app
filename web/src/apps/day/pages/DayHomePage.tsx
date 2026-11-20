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
import { AppHeader, Banner, EmptyState, Icon, PrimaryButton, Screen, Skeleton } from '@/shared/ui';
import { useT, useI18n } from '@/shared/i18n';
import { formatDateTime, localeOf } from '@/shared/i18n/date';
import { useSession } from '@/app/session';
import { useFeedback } from '@/shared/ui/toast';
import { showConfirm } from '@/shared/telegram/sdk';

/** One event row: time on the left, the event on the right. */
function EventRow({ event, onOpen }: { event: DayEvent; onOpen: () => void }) {
  const t = useT();
  const { lang } = useI18n();
  const now = Date.now();
  const running = Date.parse(event.starts_at) <= now && Date.parse(event.ends_at) > now;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${t('dayEventDetails')}: ${event.title}`}
      className="flex min-h-16 w-full items-center gap-3 rounded-[20px] border border-line/80 bg-surface p-3 text-left hover:border-accent/40 focus-visible:outline-2 focus-visible:outline-accent active:bg-neutral-soft"
    >
      <span className="flex min-h-10 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-neutral-soft/75 px-1 text-center text-caption tabular-nums text-ink-2">
        <span className="font-semibold text-accent">
          {event.all_day ? t('dayAllDay') : formatDateTime(event.starts_at, lang).split(', ').pop()}
        </span>
        {!event.all_day ? <span>{formatDateTime(event.ends_at, lang).split(', ').pop()}</span> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 break-words text-body-strong text-ink [overflow-wrap:anywhere]">{event.title}</span>
          {running ? <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-chip font-semibold text-accent">{t('dayNow')}</span> : null}
        </span>
        {event.location ? <span className="block break-words pt-0.5 text-caption text-ink-2 [overflow-wrap:anywhere]">{event.location}</span> : null}
      </span>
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
      <Screen header={<AppHeader title={t('dayImport')} onBack={() => setImporting(false)} leadingIcon="document_scanner" />} bottomSpace>
        <TimetableImporter week={selected} available={status.data?.import_available === true} onClose={() => setImporting(false)} />
      </Screen>
    );
  }
  if (editing) {
    return (
      <Screen header={<AppHeader title={t('dayEventDetails')} onBack={() => setEditing(null)} leadingIcon="event" />} bottomSpace>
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
      <Screen header={<AppHeader title={t('dayCreate')} onBack={() => setComposing(false)} leadingIcon="event" />} bottomSpace>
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
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-4 pt-4 md:pt-6">
        {session === 'outside' ? <Banner tone="warning" icon="info" title={t('openInTelegram')} /> : null}
        {ready && !weatherCity ? (
          <Banner tone="info" icon="partly_cloudy_day" title={t('dayWeatherSetupPrompt')} action={<Link to="/profile#weather" className="inline-flex min-h-11 items-center font-semibold">{t('dayWeatherSetup')}</Link>} />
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

        <section className="overflow-hidden rounded-[24px] border border-line/80 bg-surface shadow-sm shadow-ink/5">
          <div className="flex items-center gap-2 bg-linear-to-r from-accent-soft to-surface p-2.5 sm:p-3">
            <button
              type="button"
              onClick={() => setGridOpen((open) => !open)}
              aria-expanded={gridOpen}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl p-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:bg-surface/60"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface text-accent">
                <Icon name="event" size={19} />
              </span>
              <span className="min-w-0 flex-1 text-body-strong capitalize text-ink">
                {new Intl.DateTimeFormat(localeOf(lang), { weekday: 'long', day: 'numeric', month: 'long' }).format(selected)}
              </span>
              <Icon name={gridOpen ? 'expand_less' : 'expand_more'} size={20} className="shrink-0 text-ink-2" />
            </button>
            <button type="button" onClick={goToday} className="flex min-h-11 shrink-0 items-center rounded-xl bg-accent-soft px-3 text-body-secondary-strong text-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:opacity-80">
              {t('dayToday')}
            </button>
          </div>

          {gridOpen ? (
            <MonthGrid
              month={month}
              selected={selected}
              counts={counts}
              onSelectDay={selectDay}
              onMonthChange={setMonth}
            />
          ) : null}
        </section>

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
              className="motion-tap flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent focus-visible:outline-2 focus-visible:outline-accent active:opacity-80"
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
            <div className="rounded-[24px] border border-line/80 bg-surface">
              <EmptyState
                icon="event_available"
                title={t(!linked ? 'dayConnectToSee' : 'dayNoEvents')}
                text={linked ? t('dayNoEventsText') : undefined}
              />
            </div>
          )
        ) : null}

        {linked && !status.data?.builtin ? (
          <button type="button" disabled={confirmingDisconnect || disconnect.isPending} onClick={() => void unlink()} className="min-h-11 px-4 text-body-secondary text-ink-2 disabled:opacity-50">
            {t('dayDisconnect')}
          </button>
        ) : null}
      </div>
    </Screen>
  );
}
