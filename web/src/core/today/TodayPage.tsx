import { Fragment, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useSplitGroups } from '@/apps/split/api';
import { BackButton } from '@/shared/telegram/hooks';
import { localDayKey } from '@/apps/day/calendar';
import { api } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { formatDateTime, formatDayMonth, formatMonthDay, formatTime, weekdayName } from '@/shared/i18n/date';
import { AppHeader, Banner, Card, Icon, Screen, Skeleton } from '@/shared/ui';
import { deviceStorage } from '@/shared/telegram/sdk';
import { readResume, resumeKey } from './resume';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';
import type { PostReminder } from './PostReminder';
import { NewYearCard } from './NewYearCard';

type Summary = {
  date: string;
  events: TodayEvent[];
  meetings?: TodayEvent[];
  deadlines: { id: string; title: string; date: string }[];
  unread: number;
  builtin_calendar: boolean;
  reminders?: PostReminder[] | null;
  needs_response?: { id: string; kind: 'meeting' | 'pulse_vote'; title: string; deadline: string }[];
  more_responses?: boolean;
};
type TodayEvent = { id: string; title: string; starts_at: string; all_day: boolean; meeting?: boolean };

const labels = {
  ru: {
    plans: 'Планы', deadlines: 'Дедлайны', noPlans: 'На сегодня планов нет',
    addEvent: 'Добавить событие', noDeadlines: 'Ближайших дедлайнов нет',
    openCalendar: 'Открыть календарь', external: 'События во внешнем календаре', dueToday: 'Срок сегодня',
    customize: 'Настроить', done: 'Готово', reset: 'По умолчанию', up: 'Выше', down: 'Ниже',
    resume: 'Продолжить', resumeWork: 'Черновик заявки', resumeReceipt: 'Незавершённый чек',
    reminders: 'Напоминания', feedPost: 'Публикация в Ленте', artPost: 'Работа в SruArt',
    responses: 'Нужен мой ответ', invite: 'Приглашение на встречу', vote: 'Голосование за время', moreResponses: 'Все в SruPulse',
    quick: 'Быстрые действия', uploadReceipt: 'Загрузить чек', createTask: 'Создать заявку', needHelp: 'Нужна помощь', canDo: 'Могу сделать', chooseGroup: 'Выберите группу', newGroup: 'Создать группу', close: 'Закрыть',
  },
  kk: {
    plans: 'Жоспарлар', deadlines: 'Мерзімдер', noPlans: 'Бүгінге жоспар жоқ',
    addEvent: 'Оқиға қосу', noDeadlines: 'Жақын арада мерзімі бітетін тапсырма жоқ',
    openCalendar: 'Күнтізбені ашу', external: 'Сыртқы күнтізбедегі оқиғалар', dueToday: 'Мерзімі бүгін',
    customize: 'Баптау', done: 'Дайын', reset: 'Әдепкі рет', up: 'Жоғары', down: 'Төмен',
    resume: 'Жалғастыру', resumeWork: 'Өтінім нобайы', resumeReceipt: 'Аяқталмаған чек',
    reminders: 'Еске салулар', feedPost: 'Лентадағы жазба', artPost: 'SruArt-тағы жұмыс',
    responses: 'Жауабым керек', invite: 'Кездесуге шақыру', vote: 'Уақытқа дауыс беру', moreResponses: 'Барлығы SruPulse-та',
    quick: 'Жылдам әрекеттер', uploadReceipt: 'Чекті жүктеу', createTask: 'Өтінім жасау', needHelp: 'Көмек керек', canDo: 'Орындай аламын', chooseGroup: 'Топты таңдаңыз', newGroup: 'Топ құру', close: 'Жабу',
  },
  en: {
    plans: 'Schedule', deadlines: 'Deadlines', noPlans: 'Nothing planned for today',
    addEvent: 'Add an event', noDeadlines: 'No upcoming deadlines',
    openCalendar: 'Open calendar', external: 'Events in your external calendar', dueToday: 'Due today',
    customize: 'Customize', done: 'Done', reset: 'Reset to default', up: 'Move up', down: 'Move down',
    resume: 'Continue', resumeWork: 'Task draft', resumeReceipt: 'Unfinished receipt',
    reminders: 'Reminders', feedPost: 'Feed post', artPost: 'SruArt artwork',
    responses: 'Needs my response', invite: 'Meeting invitation', vote: 'Vote for a time', moreResponses: 'See all in SruPulse',
    quick: 'Quick actions', uploadReceipt: 'Upload receipt', createTask: 'Create a task', needHelp: 'Need help', canDo: 'I can do it', chooseGroup: 'Choose a group', newGroup: 'Create a group', close: 'Close',
  },
};
const origin = { fromToday: true };
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const textLink = `inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-1 text-body-secondary-strong text-accent ${focus}`;
const defaultOrder = ['responses', 'plans', 'deadlines', 'reminders', 'activity', 'resume'] as const;
type Block = typeof defaultOrder[number];
type Layout = { order: Block[]; hidden: Block[] };

function readLayout(key: string): Layout {
  const defaults: Layout = { order: [...defaultOrder], hidden: [] };
  try {
    const value = JSON.parse(deviceStorage.get(key) ?? 'null');
    if (!Array.isArray(value?.order) || !Array.isArray(value?.hidden)) return defaults;
    const savedOrder = value.order.filter((id: Block) => defaultOrder.includes(id));
    return { order: [...new Set<Block>([...(savedOrder.includes('responses') ? [] : ['responses' as const]), ...savedOrder, ...defaultOrder])],
      hidden: defaultOrder.filter(id => value.hidden.includes(id)) };
  } catch {
    return defaults;
  }
}

export function TodayPage() {
  const { me } = useSession();
  return <TodayScreen key={me?.id} userId={me?.id} />;
}

function TodayScreen({ userId }: { userId?: string }) {
  const { lang, t } = useI18n();
  const [day, setDay] = useState(() => localDayKey(new Date()));
  const storageKey = userId ? `srunal.today.layout.${userId}` : '';
  useDeviceKeys(storageKey, userId ? resumeKey(userId) : '');
  const [layout, setLayout] = useState(() => readLayout(storageKey));
  const [customizing, setCustomizing] = useState(false);
  const [quick, setQuick] = useState<'closed' | 'menu' | 'receipt' | 'work'>('closed');
  const navigate = useNavigate();
  const groups = useSplitGroups(quick === 'receipt');
  const resume = userId ? readResume(userId) : null;
  const visible = layout.order.filter(id => !layout.hidden.includes(id));
  const fetchSummary = Boolean(userId && visible.some(id => id !== 'resume'));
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
    queryKey: ['today', userId, timezone, day],
    queryFn: ({ signal }) => api<Summary>(`/me/today?${new URLSearchParams({ tz: timezone })}`, { signal }),
    enabled: fetchSummary,
    refetchOnWindowFocus: 'always',
  });
  const copy = labels[lang];
  const closeQuick = () => setQuick('closed');
  const openQuick = (target: string, state: Record<string, unknown> = {}) => {
    setQuick('closed');
    navigate(target, { state: { ...origin, ...state } });
  };
  const data = summary.data;
  const actions = data?.needs_response;
  const refetchSummary = summary.refetch;
  useEffect(() => {
    const now = Date.now();
    const next = Math.min(...(actions ?? []).map(item => Date.parse(item.deadline)).filter(deadline => deadline > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => { void refetchSummary(); }, Math.min(2_147_483_647, next - now + 200));
    return () => window.clearTimeout(timer);
  }, [actions, refetchSummary]);
  const plans = data?.meetings?.length
    ? [...data.events, ...data.meetings].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    : data?.events ?? [];
  const currentDay = data?.date ?? day;
  const date = new Date(`${currentDay}T12:00:00`);
  const weekday = weekdayName(date, lang);
  const names = { responses: copy.responses, plans: copy.plans, deadlines: copy.deadlines, reminders: copy.reminders, activity: t('activityTitle'), resume: copy.resume };

  const saveLayout = (next: Layout) => {
    setLayout(next);
    if (storageKey) deviceStorage.set(storageKey, JSON.stringify(next));
  };
  const move = (index: number, by: number) => {
    const order = [...layout.order];
    const item = order[index];
    const neighbor = order[index + by];
    if (!item || !neighbor) return;
    order[index] = neighbor;
    order[index + by] = item;
    saveLayout({ ...layout, order });
  };
  const blocks = {
    responses: Boolean(actions?.length) && <section aria-labelledby="today-responses">
      <Card className="rounded-[22px] border border-line px-4 py-2 md:px-5">
        <h2 id="today-responses" className="py-2 text-headline-md font-semibold text-ink">{copy.responses}</h2>
        <ul className="divide-y divide-line">
          {actions?.filter(item => Date.parse(item.deadline) > Date.now()).map(item => {
            const meeting = item.kind === 'meeting';
            return <li key={`${item.kind}:${item.id}`}>
              <Link className={`flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 text-ink ${focus}`}
                to={`/apps/pulse/${meeting ? 'meetings' : 'status'}/${item.id}`} state={origin}>
                <Icon name={meeting ? 'event' : 'schedule'} size={21} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block text-body-strong">{item.title}</span>
                  <span className="text-caption text-ink-2">{meeting ? copy.invite : copy.vote} · <time dateTime={item.deadline}>{formatDateTime(item.deadline, lang)}</time></span>
                </span>
                <Icon name="chevron_right" size={18} className="shrink-0 text-ink-2" />
              </Link>
            </li>;
          })}
        </ul>
        {data?.more_responses && <Link to="/apps/pulse" state={origin} className={textLink}>{copy.moreResponses}<Icon name="chevron_right" size={18} /></Link>}
      </Card>
    </section>,
    plans: data && <section aria-labelledby="today-plans">
          {plans.length ? <Card className="rounded-[22px] border border-line px-4 py-2 md:px-5">
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
              <h2 id="today-plans" className="text-headline-md font-semibold text-ink">{copy.plans}</h2>
              <Link to="/calendar" state={origin} className={textLink}>{t('calendar')}<Icon name="chevron_right" size={18} /></Link>
            </div>
            <ul className="pb-1">
              {plans.map((event, index) => <li key={`${event.meeting ? 'pulse' : 'day'}:${event.id}`} className={index > 1 ? 'border-t border-line' : undefined}>
                <Link to={event.meeting ? `/apps/pulse/meetings/${event.id}` : `/calendar?event=${event.id}`} state={origin}
                  className={`grid min-h-12 grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-xl px-2.5 py-2.5 text-ink hover:bg-neutral-soft/60 min-[360px]:grid-cols-[4.75rem_minmax(0,1fr)_auto] ${focus} ${index === 0 ? 'bg-accent-soft' : ''}`}>
                  <span className={`text-caption font-semibold tabular-nums ${index === 0 ? 'text-accent' : 'text-ink-2'}`}>
                    {event.all_day ? t('dayAllDay') : <time dateTime={event.starts_at}>{formatTime(event.starts_at, lang)}</time>}
                  </span>
                  <span className="text-body-secondary-strong [overflow-wrap:anywhere] min-[360px]:text-body-strong">{event.title}
                    {event.meeting && <span className="block text-caption text-accent">SruPulse</span>}
                  </span>
                  <Icon name="chevron_right" size={16} className="text-ink-2" />
                </Link>
              </li>)}
            </ul>
          </Card> : <Card className="gap-5 rounded-[22px] border border-line p-5">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent"><Icon name="calendar_month" size={25} /></span>
              <h2 id="today-plans" className="min-w-0 text-headline-md font-semibold text-ink">{data.builtin_calendar ? copy.noPlans : copy.external}</h2>
            </div>
            <Link to="/calendar" state={data.builtin_calendar ? { ...origin, createDayEvent: true } : origin}
              className={`motion-tap inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl bg-accent px-3.5 py-2 text-button text-page ${focus}`}>
              <Icon name={data.builtin_calendar ? 'add' : 'calendar_month'} size={20} />
              {data.builtin_calendar ? copy.addEvent : copy.openCalendar}
            </Link>
          </Card>}
        </section>,
    deadlines: data && <section aria-label={copy.deadlines}>
          {data.deadlines.length ? <Card className="rounded-[20px] border border-line px-4 py-2 md:px-5">
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
              <h2 className="text-body-strong text-ink">{copy.deadlines}</h2>
              <Link to="/apps/work/mine" state={origin} className={textLink}>{t('workMine')}<Icon name="chevron_right" size={18} /></Link>
            </div>
            <ul>
              {data.deadlines.map(task => <li key={task.id} className="border-t border-line">
                <Link to={`/apps/work/task/${task.id}`} state={origin} className={`flex min-h-12 items-center justify-between gap-3 rounded-lg py-2 text-ink hover:text-accent ${focus}`}>
                  <span className="min-w-0 text-body-secondary-strong [overflow-wrap:anywhere]">{task.title}</span>
                  <time dateTime={task.date} className={`max-w-[42%] shrink-0 text-right text-caption ${task.date === currentDay ? 'rounded-lg bg-accent-soft px-2 py-1 font-semibold text-accent' : 'text-ink-2'}`}>
                    {task.date === currentDay ? copy.dueToday : formatDayMonth(new Date(`${task.date}T12:00:00`), lang)}
                  </time>
                </Link>
              </li>)}
            </ul>
          </Card> : <Link to="/apps/work/mine" state={origin} aria-label={`${copy.noDeadlines}. ${t('workMine')}`}
            className={`flex min-h-16 items-center gap-3 rounded-[20px] border border-line bg-surface px-4 py-3 text-ink hover:text-accent ${focus}`}>
            <Icon name="assignment" size={21} className="shrink-0 text-ink-2" />
            <span className="min-w-0 flex-1 text-body-secondary-strong">{copy.noDeadlines}</span>
            <Icon name="chevron_right" size={19} className="text-ink-2" />
          </Link>}
        </section>,
    reminders: !!data?.reminders?.length && <Card className="rounded-[20px] border border-line px-4 py-2">
      <h2 className="flex min-h-11 items-center gap-2 text-body-strong text-ink">
        <Icon name="notifications" className="text-accent" size={19} />{copy.reminders}
      </h2>
      <ul>{data.reminders.map(item => <li key={`${item.source}-${item.post_id}`} className="border-t border-line">
        <Link to={item.source === 'art' ? `/apps/art/post/${item.post_id}` : `/posts/${item.post_id}`}
          state={origin} className={`flex min-h-12 items-center gap-3 rounded-lg py-2 text-ink hover:text-accent ${focus}`}>
          <span className="min-w-0 flex-1 text-body-secondary-strong">
            {item.source === 'art' ? copy.artPost : copy.feedPost}
            <time dateTime={item.due_at} className="block text-caption text-ink-2">{formatDateTime(item.due_at, lang)}</time>
          </span>
          <Icon name="chevron_right" className="text-ink-2" size={19} />
        </Link>
      </li>)}</ul>
    </Card>,
    activity: data && <Link to="/profile/activity?unread=1" state={origin}
          className={`flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-2 text-body-strong text-ink hover:text-accent md:col-span-2 ${focus}`}>
          <Icon name="notifications" size={21} className="text-ink-2" /><span className="min-w-0 flex-1">{t('activityTitle')}</span>
          {data.unread > 0 ? <span className="rounded-full bg-accent-soft px-2.5 py-1 text-body-secondary-strong text-accent">
            <span className="sr-only">{t('activityUnreadFilter')} </span>{data.unread === 100 ? '100+' : data.unread}
          </span> : null}
          <Icon name="chevron_right" size={19} className="text-ink-2" />
        </Link>,
    resume: resume && <Link
      to={resume.kind === 'work' ? '/apps/work/new' : `/apps/split/${resume.groupId}/receipts/${resume.receiptId}`}
      state={origin}
      className={`flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-ink hover:text-accent md:col-span-2 ${focus}`}>
      <Icon name={resume.kind === 'work' ? 'assignment' : 'receipt_long'} className="text-accent" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body-strong">{copy.resume}</span>
        <span className="text-caption text-ink-2">{resume.kind === 'work' ? copy.resumeWork : copy.resumeReceipt}</span>
      </span>
      <Icon name="chevron_right" size={19} className="text-ink-2" />
    </Link>,
  };

  return <Screen header={<AppHeader title={t('todayNav')} leadingIcon="schedule" />}>
    <div className="mx-auto grid w-full max-w-[960px] items-start gap-4 pt-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:gap-5 md:pt-7"
      data-tab-scroll-ready={!(fetchSummary && summary.isPending)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 px-1 pb-1 md:col-span-2">
        <div>
          <p className="text-body-secondary-strong text-ink-2 first-letter:uppercase">{weekday}</p>
          <time dateTime={currentDay} className="mt-0.5 block text-[clamp(1.75rem,5vw,2.25rem)] font-bold leading-tight tracking-tight text-ink">
            {formatMonthDay(date, lang)}
          </time>
        </div>
        <div className="flex items-center gap-2">
          {userId ? <button type="button" aria-label={copy.quick} aria-expanded={quick !== 'closed'} onClick={() => setQuick(quick === 'closed' ? 'menu' : 'closed')}
            className={`grid size-11 place-items-center rounded-xl bg-accent text-page shadow-sm ${focus}`}><Icon name={quick === 'closed' ? 'add' : 'close'} size={23} /></button> : null}
          {userId ? <button type="button" className={textLink} aria-expanded={customizing}
            aria-controls={customizing ? 'today-layout' : undefined} onClick={() => setCustomizing(!customizing)}>
            <Icon name="settings" size={19} />{customizing ? copy.done : copy.customize}
          </button> : null}
        </div>
      </div>
      {quick !== 'closed' ? <Card className="gap-2 rounded-[20px] border border-line p-3 md:col-span-2" aria-label={copy.quick}>
        <BackButton onClick={closeQuick} />
        {quick === 'menu' ? <>
          <button type="button" className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-body-strong text-ink ${focus}`} onClick={() => openQuick('/calendar', { createDayEvent: true })}><Icon name="event" className="text-accent" />{copy.addEvent}</button>
          <button type="button" className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-body-strong text-ink ${focus}`} onClick={() => setQuick('receipt')}><Icon name="receipt_long" className="text-accent" />{copy.uploadReceipt}</button>
          <button type="button" className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-body-strong text-ink ${focus}`} onClick={() => setQuick('work')}><Icon name="assignment" className="text-accent" />{copy.createTask}</button>
        </> : null}
        {quick === 'receipt' ? <>
          <h2 className="px-2 text-body-strong text-ink">{copy.chooseGroup}</h2>
          {groups.isPending ? <Skeleton className="h-12" /> : null}
          {groups.isError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void groups.refetch()}>{t('retry')}</button>} /> : null}
          {groups.data?.map(group => <button type="button" key={group.id} className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-body-strong text-ink ${focus}`} onClick={() => openQuick(`/apps/split/${group.id}/receipt`)}><Icon name="receipt_long" className="text-accent" />{group.title}</button>)}
          {groups.data && !groups.data.length ? <button type="button" className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-body-strong text-accent ${focus}`} onClick={() => openQuick('/apps/split', { createGroup: true })}><Icon name="group_add" />{copy.newGroup}</button> : null}
        </> : null}
        {quick === 'work' ? <>
          <button type="button" className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-body-strong text-ink ${focus}`} onClick={() => openQuick('/apps/work/new', { workKind: 'help' })}><Icon name="help" className="text-accent" />{copy.needHelp}</button>
          <button type="button" className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-body-strong text-ink ${focus}`} onClick={() => openQuick('/apps/work/new', { workKind: 'offer' })}><Icon name="handyman" className="text-accent" />{copy.canDo}</button>
        </> : null}
        <button type="button" className={`${textLink} self-start`} onClick={closeQuick}><Icon name="close" size={18} />{copy.close}</button>
      </Card> : null}
      {customizing ? <div className="md:col-span-2" id="today-layout">
        <Card className="gap-1 rounded-[20px] border border-line p-3">
          <ul className="divide-y divide-line">
            {layout.order.map((id, index) => <li key={id} className="flex items-center gap-1">
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-1 text-body-secondary-strong">
                <input type="checkbox" checked={!layout.hidden.includes(id)} className="size-5 shrink-0 accent-accent"
                  onChange={event => saveLayout({ ...layout, hidden: event.target.checked
                    ? layout.hidden.filter(hidden => hidden !== id) : [...layout.hidden, id] })} />
                <span className="break-words">{names[id]}</span>
              </label>
              <button type="button" aria-label={`${names[id]} · ${copy.up}`} disabled={index === 0}
                className={`grid size-11 shrink-0 place-items-center rounded-xl text-accent disabled:opacity-30 ${focus}`} onClick={() => move(index, -1)}>
                <Icon name="expand_less" size={23} />
              </button>
              <button type="button" aria-label={`${names[id]} · ${copy.down}`} disabled={index === layout.order.length - 1}
                className={`grid size-11 shrink-0 place-items-center rounded-xl text-accent disabled:opacity-30 ${focus}`} onClick={() => move(index, 1)}>
                <Icon name="expand_more" size={23} />
              </button>
            </li>)}
          </ul>
          <button type="button" className={`${textLink} self-start`} onClick={() => saveLayout({ order: [...defaultOrder], hidden: [] })}>
            {copy.reset}
          </button>
        </Card>
      </div> : null}
      {!customizing && quick === 'closed' && <NewYearCard />}
      {fetchSummary && summary.isPending ? <div role="status" aria-label={t('artLoading')} className="grid gap-4 md:col-span-2 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:gap-5">
        <Skeleton className="h-44 rounded-[22px]" /><Skeleton className="h-18 rounded-[20px]" />
      </div> : null}
      {fetchSummary && summary.isError ? <div className="md:col-span-2"><Banner tone="danger" icon="error" title={t('error')}
        action={<button type="button" className="min-h-11" disabled={summary.isFetching} onClick={() => void summary.refetch()}>{t('retry')}</button>} /></div> : null}
      {visible.map(id => <Fragment key={id}>{blocks[id]}</Fragment>)}
    </div>
  </Screen>;
}
