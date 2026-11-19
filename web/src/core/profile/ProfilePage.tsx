import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { loadWeatherCity, WeatherPicker } from '@/apps/day/pages/WeatherPicker';
import { api } from '@/shared/api/client';
import { AppHeader, BetaBadge, Card, Hairline, Row, Screen, Segmented, SectionLabel, Switch } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n, type Lang } from '@/shared/i18n';
import { saveThemeMode, applyThemeMode, loadThemeMode, type ThemeMode } from '@/app/theme';
import { deviceStorage, openTelegramLink } from '@/shared/telegram/sdk';

/** The build the user is running. Shown in the profile, not hidden in a menu. */
export const APP_VERSION = `v${__APP_VERSION__}`;

/** Profile and shell settings. */
export function ProfilePage() {
  const { me, status } = useSession();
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

  return (
    <Screen header={<AppHeader title={t('settings')} leadingIcon="settings" />}>
      <SectionLabel>{t('account')}</SectionLabel>
      <Card>
        <Row
          icon="person"
          title={me?.public_name ?? t('guest')}
          subtitle={me?.username ? `@${me.username}` : t('telegramNotLinked')}
          onClick={me?.id ? () => navigate(`/people/${me.id}`) : undefined}
        />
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
          trailing={<Switch checked label={t('notifications')} onChange={() => feedback(t('soon'))} />}
        />
      </Card>

      <SectionLabel>{t('timezone')}</SectionLabel>
      <Card>
        <Row icon="schedule" title={me?.timezone ?? 'Asia/Almaty'} subtitle="GMT+5" />
      </Card>

      <SectionLabel>{t('version')}</SectionLabel>
      <Card>
        <Row icon="info" title={APP_VERSION} subtitle="SruNal" value={<BetaBadge />} iconTone="ink-2" onClick={() => navigate('/changelog')} />
        <Row icon="info" title={t('srunalRules')} onClick={() => navigate('/profile/rules')} />
      </Card>

      <div className="px-1 pt-4 text-caption text-ink-2">{t('profileNote')}</div>

      <button
        type="button"
        onClick={() => openTelegramLink('https://t.me/meownuarka')}
        className="mt-3 flex min-h-12 w-full items-center justify-center gap-1.5 rounded-[14px] bg-surface px-4 text-caption text-ink-2"
      >
        {t('supportContact')}
        <span className="font-semibold text-accent">@meownuarka</span>
      </button>
    </Screen>
  );
}
