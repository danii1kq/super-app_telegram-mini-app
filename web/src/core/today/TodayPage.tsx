import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useSession } from '@/app/session';
import { localDayKey } from '@/apps/day/calendar';
import { api } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { localeOf } from '@/shared/i18n/date';
import { AppHeader, Banner, Card, Icon, Screen, Skeleton } from '@/shared/ui';

type Summary = {
  date: string;
  events: { id: string; title: string; starts_at: string; all_day: boolean }[];
  deadlines: { id: string; title: string; date: string }[];
  unread: number;
  builtin_calendar: boolean;
};

const labels = {
  ru: { plans: 'Планы на сегодня', deadlines: 'Ближайшие дедлайны', day: 'Календарь', work: 'Мои задачи', noPlans: 'На сегодня больше нет событий.', noDeadlines: 'На ближайшие семь дней дедлайнов нет.', external: 'События внешнего календаря доступны в SruDay.' },
  kk: { plans: 'Бүгінгі жоспарлар', deadlines: 'Жақындап қалған мерзімдер', day: 'Күнтізбе', work: 'Менің тапсырмаларым', noPlans: 'Бүгінге басқа оқиға жоқ.', noDeadlines: 'Алдағы жеті күнде тапсырма мерзімі жоқ.', external: 'Сыртқы күнтізбедегі оқиғаларды SruDay арқылы ашуға болады.' },
  en: { plans: 'Today’s plans', deadlines: 'Upcoming deadlines', day: 'Calendar', work: 'My tasks', noPlans: 'No more events today.', noDeadlines: 'No deadlines in the next seven days.', external: 'Open SruDay to see events from your external calendar.' },
};
const origin = { fromToday: true };
const rowStyle = 'flex min-h-11 items-center justify-between gap-3 border-t border-line py-2.5 text-body-secondary-strong text-ink hover:text-accent focus-visible:text-accent';

export function TodayPage() {
  const { lang, t } = useI18n();
  const { me } = useSession();
  const [day, setDay] = useState(() => localDayKey(new Date()));
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const update = () => setDay(localDayKey(new Date()));
    const timer = window.setTimeout(update, Math.max(0, +midnight - Date.now()) + 200);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [day, timezone]);

  const summary = useQuery({
    queryKey: ['today', me?.id, timezone, day],
    queryFn: ({ signal }) => api<Summary>(`/me/today?${new URLSearchParams({ tz: timezone })}`, { signal }),
    enabled: !!me,
    refetchOnWindowFocus: true,
  });
  const copy = labels[lang];
  const locale = localeOf(lang);
  const date = new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' });
  const shortDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const data = summary.data;

  return <Screen header={<AppHeader title={t('todayNav')} leadingIcon="schedule" />} bottomSpace>
    <div className="mx-auto grid w-full max-w-[920px] gap-3 pt-3 md:grid-cols-2 md:pt-6">
      <p className="text-headline-md font-bold text-ink first-letter:uppercase md:col-span-2">
        {date.format(new Date(`${data?.date ?? day}T12:00:00`))}
      </p>
      {summary.isPending ? <><Skeleton className="h-32" /><Skeleton className="h-32" /></> : null}
      {summary.isError ? <div className="md:col-span-2"><Banner tone="danger" icon="error" title={t('error')}
        action={<button type="button" className="min-h-11" onClick={() => void summary.refetch()}>{t('retry')}</button>} /></div> : null}
      {data ? <>
        <Card className="border border-line">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
            <h2 className="text-body-strong">{copy.plans}</h2>
            <Link to="/calendar" state={origin} className="inline-flex min-h-11 items-center text-body-secondary-strong text-accent">{copy.day}</Link>
          </div>
          {!data.builtin_calendar || !data.events.length ? <p className="text-body-secondary text-ink-2">{data.builtin_calendar ? copy.noPlans : copy.external}</p> : null}
          {data.events.map(event => <Link key={event.id} to={`/calendar?event=${event.id}`} state={origin} className={rowStyle}>
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{event.title}</span>
            <span className="shrink-0 text-caption text-ink-2">{event.all_day ? t('dayAllDay') : clock.format(new Date(event.starts_at))}</span>
          </Link>)}
        </Card>
        <Card className="border border-line">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
            <h2 className="text-body-strong">{copy.deadlines}</h2>
            <Link to="/apps/work/mine" className="inline-flex min-h-11 items-center text-body-secondary-strong text-accent">{copy.work}</Link>
          </div>
          {!data.deadlines.length ? <p className="text-body-secondary text-ink-2">{copy.noDeadlines}</p> : null}
          {data.deadlines.map(task => <Link key={task.id} to={`/apps/work/task/${task.id}`} state={origin} className={rowStyle}>
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{task.title}</span>
            <time className="shrink-0 text-caption text-ink-2" dateTime={task.date}>{shortDate.format(new Date(`${task.date}T12:00:00`))}</time>
          </Link>)}
        </Card>
        <Link to="/profile/activity?unread=1" state={origin}
          className="flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-surface px-4 text-body-strong text-ink focus-visible:text-accent md:col-span-2">
          <Icon name="notifications" className="text-accent" />{t('activityTitle')}
          <span className="ms-auto rounded-full bg-accent-soft px-2.5 py-1 text-body-secondary-strong text-accent" aria-label={`${t('activityUnreadFilter')}: ${data.unread}`}>
            {data.unread === 100 ? '100+' : data.unread}
          </span>
        </Link>
      </> : null}
    </div>
  </Screen>;
}
