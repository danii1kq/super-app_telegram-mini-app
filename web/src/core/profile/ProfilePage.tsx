import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { loadWeatherCity, WeatherPicker } from '@/apps/day/pages/WeatherPicker';
import { api } from '@/shared/api/client';
import { AppHeader, Avatar, BetaBadge, Card, Hairline, Icon, Row, Screen, Segmented, SectionLabel, Switch } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n, type Lang } from '@/shared/i18n';
import { saveThemeMode, applyThemeMode, loadThemeMode, type ThemeMode } from '@/app/theme';
import { deviceStorage, openTelegramLink } from '@/shared/telegram/sdk';
import { useAvatar } from '@/core/social/useAvatar';

/** The build the user is running. Shown in the profile, not hidden in a menu. */
export const APP_VERSION = `v${__APP_VERSION__}`;

const settingsPanel = 'rounded-[24px] border border-line/80';

/** Profile and shell settings. */
export function ProfilePage() {
  const { me, status } = useSession();
  const avatar = useAvatar(me?.id, status === 'ready');
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { lang, setLang, t } = useI18n();
  const feedback = useFeedback();
  const [theme, setTheme] = useState<ThemeMode>(loadThemeMode);
  const [weatherCity, setWeatherCity] = useState(loadWeatherCity);
  const [friendsVisible, setFriendsVisible] = useState(true);
  const weatherSettings = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hash === '#weather') weatherSettings.current?.scrollIntoView({ block: 'start' });
  }, [hash, status]);

  // A theme chosen on another device still has to reach this one, but only when
  // this device has no choice of its own.
  useEffect(() => {
    if (!me?.theme) return;
    if (deviceStorage.get('srunal.theme')) return;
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
    setLang(next);
    void patch({ lang: next });
  };

  const accountName = me?.public_name ?? t('guest');
  const identityLayout = 'flex min-h-28 w-full items-center gap-3 bg-linear-to-br from-accent-soft via-accent-soft/45 to-surface px-4 py-5 text-left sm:gap-4 sm:px-5';
  const identity = <>
    <span className="shrink-0 rounded-full bg-surface p-1 ring-1 ring-accent/20">
      <Avatar photoUrl={avatar} name={accountName} size={56} />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-headline-lg font-bold tracking-tight text-ink [overflow-wrap:anywhere]">{accountName}</span>
      <span className="mt-0.5 block truncate text-caption text-ink-2">{me?.username ? `@${me.username}` : t('telegramNotLinked')}</span>
    </span>
  </>;

  return (
    <Screen header={<AppHeader title={t('settings')} leadingIcon="settings" />}>
      <section className="mx-auto w-full max-w-[680px] space-y-3 pt-3 md:space-y-4 md:pt-5">
        <div>
          <SectionLabel>{t('account')}</SectionLabel>
          <Card className={`${settingsPanel} shadow-sm shadow-ink/5`}>
            {me?.id ? (
              <Link
                to={`/people/${me.id}`}
                className={`${identityLayout} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:opacity-90`}
              >
                {identity}
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface text-accent">
                  <Icon name="chevron_right" size={22} />
                </span>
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
                <Row
                  icon="visibility"
                  title={t('friendsVisibleTitle')}
                  subtitle={t('friendsVisibleHint')}
                  trailing={<Switch checked={friendsVisible} label={t('friendsVisibleTitle')} onChange={(next) => { setFriendsVisible(next); void patch({ friends_visible: next }); }} />}
                />
              </>
            ) : null}
          </Card>
        </div>

        {me?.role === 'moderator' || me?.role === 'admin' ? (
          <div>
            <SectionLabel>{t('modSection')}</SectionLabel>
            <Card className={settingsPanel}>
              <Row icon="shield" title={t('modTitle')} onClick={() => navigate('/mod')} />
              {me.role === 'admin' ? (
                <>
                  <Hairline />
                  <Row icon="admin_panel_settings" title={t('adminTitle')} onClick={() => navigate('/admin')} />
                </>
              ) : null}
            </Card>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          <div className="min-w-0">
            <SectionLabel>{t('appearance')}</SectionLabel>
            <Card className={`${settingsPanel} p-3 [&_button]:min-h-11`}>
              <Segmented
                options={[
                  { value: 'auto', label: t('themeAuto') },
                  { value: 'light', label: t('themeLight') },
                  { value: 'dark', label: t('themeDark') },
                ]}
                value={theme}
                onChange={changeTheme}
              />
            </Card>
          </div>

          <div className="min-w-0">
            <SectionLabel>{t('language')}</SectionLabel>
            <Card className={`${settingsPanel} p-3 [&_button]:min-h-11`}>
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
          </div>
        </div>

        {status === 'ready' ? (
          <section id="weather" ref={weatherSettings} aria-label={t('dayWeatherChoose')} className="scroll-mt-20">
            <SectionLabel>{t('dayWeatherChoose')}</SectionLabel>
            <div className={`overflow-hidden ${settingsPanel}`}>
              <WeatherPicker city={weatherCity} onChange={setWeatherCity} />
            </div>
          </section>
        ) : null}

        <div>
          <SectionLabel>{t('notifications')}</SectionLabel>
          <Card className={settingsPanel}>
            <Row
              icon="notifications"
              title={t('notificationsTitle')}
              subtitle={t('notificationsSubtitle')}
              trailing={<Switch checked label={t('notifications')} onChange={() => feedback(t('soon'))} />}
            />
          </Card>
        </div>

        <div>
          <SectionLabel>{t('timezone')}</SectionLabel>
          <Card className={settingsPanel}>
            <Row icon="schedule" title={me?.timezone ?? 'Asia/Almaty'} subtitle="GMT+5" />
          </Card>
        </div>

        <div>
          <SectionLabel>{t('version')}</SectionLabel>
          <Card className={settingsPanel}>
            <Row icon="info" title={APP_VERSION} subtitle="SruNal" value={<BetaBadge />} iconTone="ink-2" onClick={() => navigate('/changelog')} />
            <Hairline />
            <Row icon="info" title={t('srunalRules')} onClick={() => navigate('/profile/rules')} />
          </Card>
        </div>

        <div className="flex flex-col gap-3">
          <p className="px-1 text-caption text-ink-2">{t('profileNote')}</p>
          <button
            type="button"
            onClick={() => openTelegramLink('https://t.me/meownuarka')}
            className="flex min-h-12 w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl bg-accent-soft px-4 py-2 text-body-secondary text-accent focus-visible:outline-2 focus-visible:outline-accent active:opacity-80"
          >
            {t('supportContact')}
            <span className="font-semibold">@meownuarka</span>
          </button>
        </div>
      </section>
    </Screen>
  );
}
