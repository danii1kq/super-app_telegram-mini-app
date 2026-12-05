import { lazy, Suspense, useLayoutEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useDayEvents, useDayStatus, useWeather, type DayEvent } from '../api';
import { addDays, eventsOnDay, localDayKey, sortEvents, workEventDraft } from '../calendar';
import { useConnectDay, useDisconnectDay } from '../mutations';
import { EventComposer } from './EventComposer';
import { DayWeather, useWeatherCity } from './WeatherPicker';
import { TimetableImporter } from './TimetableImporter';
import { EventEditor } from './EventEditor';
import { MonthGrid } from '../MonthGrid';
import { AppHeader, Banner, EmptyState, Icon, PrimaryButton, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { useT, useI18n } from '@/shared/i18n';
import { formatDateTime, localeOf } from '@/shared/i18n/date';
import { useSession } from '@/app/session';
import { useTabMemory } from '@/app/tabMemory';
import { useFeedback } from '@/shared/ui/toast';
import { validShareId } from '@/core/social/shareLinks';
import { showConfirm } from '@/shared/telegram/sdk';

const ShareWeek = lazy(() => import('./ShareWeek'));
const MeetingSlots = lazy(() => import('./MeetingSlots'));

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
      className="flex w-full gap-3 rounded-2xl border border-line/70 bg-surface p-3 text-left active:bg-neutral-soft"
    >
      <span className="flex w-12 shrink-0 flex-col items-start pt-0.5 text-caption tabular-nums text-ink-2">
        <span className="text-body-secondary-strong text-ink">
          {event.all_day ? t('dayAllDay') : formatDateTime(event.starts_at, lang).split(', ').pop()}
        </span>
        {!event.all_day ? <span>{formatDateTime(event.ends_at, lang).split(', ').pop()}</span> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 break-words text-body-strong text-ink [overflow-wrap:anywhere]">{event.title}</span>
          {running ? <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-chip font-semibold text-accent">{t('dayNow')}</span> : null}
        </span>
        {event.pulse_meeting_id && <span className="block text-caption text-accent">SruPulse</span>}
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
  const tabMemory = useTabMemory();
  const ready = session === 'ready';
  const status = useDayStatus(ready);
  const { state } = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedEvent = params.get('event') ?? '';
  const linkedEvent = validShareId(requestedEvent) ? requestedEvent : '';
  const workDraft = workEventDraft(state?.workDeadline);
  const createFromToday = state?.fromToday === true && state?.createDayEvent === true;
  const connect = useConnectDay();
  const disconnect = useDisconnectDay();

  const [selected, setSelected] = useState(() => tabMemory?.calendar?.selected ?? new Date());
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return tabMemory?.calendar?.month ?? new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [gridOpen, setGridOpen] = useState(() => tabMemory?.calendar?.gridOpen ?? true);
  const [sharingWeek, setSharingWeek] = useState(false);
  const [findingMeeting, setFindingMeeting] = useState(false);
  const [composing, setComposing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [weatherCity] = useWeatherCity();
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const editId = editing || linkedEvent;
  const showComposer = composing || Boolean(workDraft) || createFromToday;
  const showCalendar = !importing && !editId && !showComposer;

  useLayoutEffect(() => {
    if (showCalendar && tabMemory) tabMemory.calendar = { selected, month, gridOpen };
  }, [tabMemory, showCalendar, selected, month, gridOpen]);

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
        <div data-tab-scroll-transient>
          <TimetableImporter week={selected} available={status.data?.import_available === true} onClose={() => setImporting(false)} />
        </div>
      </Screen>
    );
  }
  const closeEvent = () => {
    setEditing(null);
    if (linkedEvent && state?.fromToday) navigate('/today', { replace: true });
    else if (linkedEvent) setParams({}, { replace: true });
  };
  if (editId) {
    return (
      <Screen header={<AppHeader title={t('dayEventDetails')} onBack={closeEvent} leadingIcon="event" />} bottomSpace reading>
        <div data-tab-scroll-transient>
          <EventEditor
            id={editId}
            reminders={status.data?.builtin === true}
            onClose={closeEvent}
            onSaved={(date) => { closeEvent(); setSelected(date); setMonth(new Date(date.getFullYear(), date.getMonth(), 1)); }}
          />
        </div>
      </Screen>
    );
  }
  if (showComposer) {
    const cancel = () => {
      setComposing(false);
      if (createFromToday) navigate(-1);
      else if (workDraft) navigate('/apps/work/task/' + workDraft.taskId, { replace: true });
    };
    return (
      <Screen header={<AppHeader title={t('dayCreate')} onBack={cancel} leadingIcon="event" />} bottomSpace reading>
        <div className="pt-3" data-tab-scroll-transient>
          {workDraft && status.data?.builtin !== true ? (
            status.isPending ? <Skeleton className="h-40" /> :
              <Banner tone="warning" icon="info" title={t(status.isError ? 'error' : 'dayWorkBuiltin')}
                action={status.isError ? <button type="button" onClick={() => void status.refetch()}>{t('retry')}</button> : undefined} />
          ) : <EventComposer
            workDraft={workDraft}
            reminders={status.data?.builtin === true}
            onCancel={cancel}
            onCreated={(date) => {
              setComposing(false); setSelected(date); setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
              if (createFromToday) navigate(-1);
              else if (workDraft) navigate('/calendar', { replace: true });
            }}
          />}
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
          onBack={state?.fromToday ? () => navigate('/today') : undefined}
          trailing={
            <>
              {weatherCity ? <Link to="/calendar/weather" aria-label={t('dayWeatherDetails')}><DayWeather date={selected} days={weather.data} loading={weather.isLoading} /></Link> : null}
              {linked && <button type="button" onClick={() => setSharingWeek(true)} aria-label={t('weekShareTitle')} title={t('weekShareTitle')}
                className="grid size-11 shrink-0 place-items-center rounded-lg text-accent focus-visible:outline-2 focus-visible:outline-accent">
                <Icon name="share" size={21} />
              </button>}
            </>
          }
        />
      }
      bottomSpace
    >
      {linked && sharingWeek && <Suspense fallback={null}><ShareWeek selected={selected} onClose={() => setSharingWeek(false)} /></Suspense>}
      {linked && tabMemory && findingMeeting && <Suspense fallback={null}>
        <MeetingSlots selected={selected} onClose={() => setFindingMeeting(false)} onContinue={slots => {
          tabMemory.meetingSlots = slots;
          navigate('/apps/pulse', { state: { fromMeetingFinder: true } });
        }} />
      </Suspense>}
      <div className="day-home mx-auto flex w-full max-w-[1160px] flex-col gap-3 pt-3 md:pt-5"
        data-tab-scroll-ready={!(ready && (status.isPending || linked && events.isPending))}>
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

        {/* The selected day, with the chevron that folds the grid away. */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGridOpen((open) => !open)}
            aria-expanded={gridOpen}
            className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-line/70 bg-surface px-3 text-left active:bg-neutral-soft"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Icon name="event" size={18} />
            </span>
            <span className="min-w-0 flex-1 truncate text-body-strong capitalize text-ink">
              {new Intl.DateTimeFormat(localeOf(lang), { weekday: 'long', day: 'numeric', month: 'long' }).format(selected)}
            </span>
            <Icon name={gridOpen ? 'expand_less' : 'expand_more'} size={22} className="shrink-0 text-ink-2" />
          </button>
          <button type="button" onClick={goToday} className="flex min-h-14 shrink-0 items-center rounded-2xl bg-accent-soft px-3 text-caption font-semibold text-accent active:opacity-80">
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
            {linked && tabMemory && <SecondaryButton onClick={() => setFindingMeeting(true)}>
              <Icon name="schedule" size={18} />{t('dayFindMeeting')}
            </SecondaryButton>}

            {events.isLoading ? <><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></> : null}
            {events.isError ? <Banner tone="danger" icon="error" title={t('dayUnavailable')} action={<button type="button" onClick={() => void events.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}

            {!events.isLoading && !events.isError ? (
              dayEvents.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {dayEvents.map((event) => <EventRow key={`${event.id}:${event.starts_at}`} event={event}
                    onOpen={() => event.pulse_meeting_id
                      ? navigate(`/apps/pulse/meetings/${event.pulse_meeting_id}`, { state: { fromCalendar: true } })
                      : setEditing(event.id)} />)}
                </div>
              ) : (
                <EmptyState
                  icon="event_available"
                  title={t(!linked ? 'dayConnectToSee' : 'dayNoEvents')}
                  text={linked ? t('dayNoEventsText') : undefined}
                  action={undefined}
                />
              )
            ) : null}
          </div>
        </div>

        {linked && !status.data?.builtin ? (
          <button type="button" disabled={confirmingDisconnect || disconnect.isPending} onClick={() => void unlink()} className="min-h-11 px-4 text-body-secondary text-ink-2 disabled:opacity-50">
            {t('dayDisconnect')}
          </button>
        ) : null}
      </div>
    </Screen>
  );
}
