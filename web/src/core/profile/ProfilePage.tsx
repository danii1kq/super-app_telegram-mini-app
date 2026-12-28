import { useContext, useEffect, useRef, useState } from 'react';
import { WinterContext } from '@/app/winterTheme';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useWeatherCity, WeatherPicker } from '@/apps/day/pages/WeatherPicker';
import { api } from '@/shared/api/client';
import { AppHeader, Avatar, BetaBadge, Card, Hairline, Icon, Row, Screen, Segmented, SectionLabel, Switch } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n, type Lang } from '@/shared/i18n';
import { saveThemeMode, applyThemeMode, loadThemeMode, THEME_KEY, type ThemeMode } from '@/app/theme';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';
import { deviceStorage, openTelegramLink, requestBotWriteAccess, tg } from '@/shared/telegram/sdk';
import { useAvatar } from '@/core/social/useAvatar';
import { useActivitySummary } from './ActivityPage';
import { QuietHoursFields, type QuietHoursInput } from './QuietHoursFields';
import { newsCopy } from './newsCopy';

/** The build the user is running. Shown in the profile, not hidden in a menu. */
export const APP_VERSION = `v${__APP_VERSION__}`;

/** Profile and shell settings. */
export function ProfilePage() {
  const { me, status } = useSession();
  const avatar = useAvatar(me?.id, status === 'ready');
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { lang, setLang, t } = useI18n();
  const feedback = useFeedback();
  useDeviceKeys(THEME_KEY);
  const [theme, setTheme] = useState<ThemeMode>(loadThemeMode);
  const winter = useContext(WinterContext);
  const [weatherCity, setWeatherCity] = useWeatherCity();
  const [friendsVisible, setFriendsVisible] = useState(true);
  const summary = useActivitySummary();
  const cache = useQueryClient();
  const notificationSettings = useMutation({
    mutationFn: async (body: { bot_notifications_opt_in?: boolean; activity_bot_notifications?: boolean; news_bot_notifications?: boolean; quiet_hours?: QuietHoursInput }) => {
      if (body.bot_notifications_opt_in && tg?.requestWriteAccess && !await requestBotWriteAccess()) return false;
      await api('/me/settings', { method: 'PATCH', body });
      return true;
    },
    onSuccess: async saved => {
      if (!saved) { feedback(t('splitBotAccessDeclined'), 'error'); return; }
      await cache.invalidateQueries({ queryKey: ['activity', me?.id, 'summary'] });
      feedback(t('saved'));
    },
    onError: () => feedback(t('saveFailed'), 'error'),
  });
  const weatherSettings = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hash === '#weather') weatherSettings.current?.scrollIntoView({ block: 'start' });
  }, [hash, status]);

  // A theme chosen on another device still has to reach this one, but only when
  // this device has no choice of its own.
  useEffect(() => {
    if (!me?.theme) return;
    if (deviceStorage.get(THEME_KEY)) return;
    setTheme(me.theme);
    saveThemeMode(me.theme);
    applyThemeMode(me.theme);
  }, [me?.theme]);

  useEffect(() => {
    if (typeof me?.friends_visible === 'boolean') setFriendsVisible(me.friends_visible);
  }, [me?.friends_visible]);

  const patch = async (body: Record<string, unknown>) => {
    try {
      await api('/me/settings', { method: 'PATCH', body });
      feedback(t('saved'));
    } catch {
      feedback(t('saveFailed'), 'error');
    }
  };

  const changeTheme = (next: ThemeMode) => {
    setTheme(next);
    saveThemeMode(next);
    applyThemeMode(next);
    void patch({ theme: next });
  };

  const changeLang = (next: Lang) => {
    void setLang(next).then(applied => {
      if (applied) void patch({ lang: next });
    }, () => feedback(t('saveFailed'), 'error'));
  };

  const accountName = me?.public_name ?? t('guest');
  const identityLayout = 'flex min-h-24 w-full items-center gap-4 bg-linear-to-br from-accent-soft to-surface px-4 py-4 text-left';
  const identity = <>
    <span className="shrink-0 rounded-full ring-2 ring-surface">
      <Avatar photoUrl={avatar} name={accountName} size={54} />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-headline-lg font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">{accountName}</span>
      <span className="mt-0.5 block truncate text-caption text-ink-2">{me?.username ? `@${me.username}` : t('telegramNotLinked')}</span>
    </span>
  </>;

  return (
    <Screen header={<AppHeader title={t('settings')} leadingIcon="settings" />}>
      <section data-tab-scroll-ready={!summary.isPending} className="mx-auto w-full max-w-[680px] pt-1 md:pt-4">
      <SectionLabel>{t('account')}</SectionLabel>
      <Card className="rounded-[22px] border border-line/70">
        {me?.id ? (
          <Link
            to={`/people/${me.id}`}
            className={`${identityLayout} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:opacity-90`}
          >
            {identity}
            <Icon name="chevron_right" size={22} className="shrink-0 text-accent" />
          </Link>
        ) : <div className={identityLayout}>{identity}</div>}
        {status === 'ready' ? (
          <>
            <Hairline />
            <Row
              icon="group"
              title={t('friendsOpen')}
              onClick={() => navigate('/friends')}
            />
            <Hairline />
            <Row icon="notifications" title={t('activityTitle')}
              value={summary.data?.unread ? <span className="rounded-full bg-accent-soft px-2 py-1 font-semibold text-accent"
                aria-label={t('activityUnread')}>{summary.data.unread === 100 ? '99+' : summary.data.unread}</span> : undefined}
              onClick={() => navigate('/profile/activity')} />
            <Hairline />
            <Row icon="shield" title={t('myModeration')} onClick={() => navigate('/profile/moderation')} />
            <Hairline />
            <Row
              icon="visibility"
              title={t('friendsVisibleTitle')}
              subtitle={t('friendsVisibleHint')}
              trailing={<Switch checked={friendsVisible} label={t('friendsVisibleTitle')} onChange={(next) => { setFriendsVisible(next); void patch({ friends_visible: next }); }} />}
            />
          </>
        ) : null}
      </Card>

      {me?.role === 'moderator' || me?.role === 'admin' ? (
        <>
          <SectionLabel>{t('modSection')}</SectionLabel>
          <Card>
            <Row icon="shield" title={t('modTitle')} onClick={() => navigate('/mod')} />
            {me.role === 'admin' ? (
              <>
                <Hairline />
                <Row icon="admin_panel_settings" title={t('adminTitle')} onClick={() => navigate('/admin')} />
              </>
            ) : null}
          </Card>
        </>
      ) : null}

      <SectionLabel>{t('appearance')}</SectionLabel>
      <Card className="p-3">
        <Segmented
          options={[
            { value: 'auto', label: t('themeAuto') },
            { value: 'light', label: t('themeLight') },
            { value: 'dark', label: t('themeDark') },
          ]}
          value={theme}
          onChange={changeTheme}
        />
        {winter?.year && <div className="flex items-center gap-3 px-1 pt-3">
          <div className="min-w-0 flex-1">
            <p className="text-body-secondary-strong text-ink">{t('winterTheme')}</p>
            <p className="text-caption text-ink-2">{t('winterDates')}</p>
          </div>
          <Switch label={t('winterTheme')} checked={winter.enabled} onChange={winter.change} />
        </div>}
      </Card>

      <SectionLabel>{t('language')}</SectionLabel>
      <Card className="p-3">
        <Segmented
          options={[
            { value: 'ru', label: 'Русский' },
            { value: 'kk', label: 'Қазақша' },
            { value: 'en', label: 'English' },
          ]}
          value={lang}
          onChange={changeLang}
        />
      </Card>

      {status === 'ready' ? <section id="weather" ref={weatherSettings} aria-label={t('dayWeatherChoose')} className="scroll-mt-20">
        <SectionLabel>{t('dayWeatherChoose')}</SectionLabel>
        <WeatherPicker city={weatherCity} onChange={setWeatherCity} />
      </section> : null}

      <SectionLabel>{t('notifications')}</SectionLabel>
      <Card>
        <Row
          icon="notifications"
          title={t('notificationsTitle')}
          subtitle={t('notificationsSubtitle')}
          trailing={summary.data ? <Switch checked={summary.data.bot_enabled} label={t('notificationsTitle')}
            onChange={next => { if (!notificationSettings.isPending) notificationSettings.mutate({ bot_notifications_opt_in: next }); }} />
            : summary.isError ? <button type="button" className="min-h-11 text-accent" onClick={() => void summary.refetch()}>{t('retry')}</button> : undefined}
        />
        {summary.data?.bot_enabled && <>
          {summary.data.bot_chat_available === false && <>
            <Hairline />
            <Row icon="notifications_off" title={t('botReconnect')} subtitle={t('botReconnectHint')}
              onClick={() => {
                if (notificationSettings.isPending) return;
                if (tg?.requestWriteAccess) notificationSettings.mutate({ bot_notifications_opt_in: true });
                else openTelegramLink('https://t.me/srunal_bot');
              }} />
          </>}
          <Hairline />
          <Row icon="chat_bubble" title={t('activityBotTitle')} trailing={
            <Switch checked={summary.data.activity_bot_enabled} label={t('activityBotTitle')}
              onChange={next => { if (!notificationSettings.isPending) notificationSettings.mutate({ activity_bot_notifications: next }); }} />
          } />
          <Hairline />
          <Row icon="notifications" title={newsCopy[lang].bot} trailing={
            <Switch checked={Boolean(summary.data.news_bot_enabled)} label={newsCopy[lang].bot}
              onChange={next => { if (!notificationSettings.isPending) notificationSettings.mutate({ news_bot_notifications: next }); }} />
          } />
          {summary.data.quiet_hours && <QuietHoursFields
            key={`${summary.data.quiet_hours.start}-${summary.data.quiet_hours.end}`}
            value={summary.data.quiet_hours} pending={notificationSettings.isPending}
            save={quiet_hours => notificationSettings.mutate({ quiet_hours })} />}
        </>}
      </Card>

      <SectionLabel>{t('timezone')}</SectionLabel>
      <Card>
        <Row icon="schedule" title={me?.timezone ?? 'Asia/Almaty'} subtitle="GMT+5" />
      </Card>

      <SectionLabel>{t('version')}</SectionLabel>
      <Card>
        <Row icon="info" title={APP_VERSION} subtitle="SruNal" value={<BetaBadge />} iconTone="ink-2" onClick={() => navigate('/changelog')} />
        <Row icon="notifications" title={newsCopy[lang].title} onClick={() => navigate('/profile/news')} />
        <Row icon="info" title={t('srunalRules')} onClick={() => navigate('/profile/rules')} />
      </Card>

      <div className="px-1 pt-4 text-caption text-ink-2">{t('profileNote')}</div>

      <button
        type="button"
        onClick={() => openTelegramLink('https://t.me/meownuarka')}
        className="mt-3 flex min-h-12 w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-line/70 bg-surface px-4 py-2 text-caption text-ink-2"
      >
        {t('supportContact')}
        <span className="font-semibold text-accent">@meownuarka</span>
      </button>
      </section>
    </Screen>
  );
}
