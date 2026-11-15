import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWeather, useWeatherHourly, type WeatherHour } from '../api';
import { loadWeatherCity, weatherIcon } from './WeatherPicker';
import { localDayKey } from '../calendar';
import { AppHeader, Banner, Icon, Screen, Skeleton } from '@/shared/ui';
import { useI18n, useT } from '@/shared/i18n';
import { formatDateTime, localeOf } from '@/shared/i18n/date';
import { useSession } from '@/app/session';

/**
 * Weather by the hour.
 *
 * The block in SruDay answers "what is the day like"; this screen answers "when".
 * The first row is the current hour, so the list starts where the person is, and
 * a row with rain shows the chance instead of hiding it behind a tap.
 */
export function DayWeatherPage() {
  const t = useT();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const { status } = useSession();
  const ready = status === 'ready';
  const [city] = useState(loadWeatherCity);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const days = useWeather(city, zone, ready);
  const hours = useWeatherHourly(city, zone, ready);
  const today = days.data?.find((day) => day.date === localDayKey(new Date()));

  return (
    <Screen header={<AppHeader title={t('dayWeatherDetails')} onBack={() => navigate('/calendar')} leadingIcon="partly_cloudy_day" />} bottomSpace>
      <div className="flex flex-col gap-3 pt-3">
        {!city ? <Banner tone="info" icon="partly_cloudy_day" title={t('dayWeatherSetupPrompt')} /> : null}

        {city && today ? (
          <div className="flex items-center gap-3 rounded-[14px] bg-surface p-4">
            <span className="flex size-12 shrink-0 items-center justify-center">
              <Icon name={weatherIcon(today.code)} size={40} className="block text-accent" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-headline-lg tabular-nums text-ink">{Math.round(today.min)}° / {Math.round(today.max)}°C</p>
              <p className="break-words text-caption text-ink-2">{city.name}{city.country ? `, ${city.country}` : ''}</p>
            </div>
          </div>
        ) : null}

        {hours.isLoading ? <><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></> : null}
        {hours.isError ? (
          <Banner tone="warning" icon="cloud_off" title={t('dayWeatherUnavailable')} action={
            <button type="button" onClick={() => void hours.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>
          } />
        ) : null}

        {hours.data?.length ? (
          <div className="overflow-hidden rounded-[14px] bg-surface">
            {hours.data.map((hour, index) => (
              <HourRow key={hour.time} hour={hour} lang={lang} first={index === 0} />
            ))}
          </div>
        ) : null}

        <p className="px-1 pt-1 text-caption text-ink-2">{t('dayWeatherHourlyNote')}</p>
      </div>
    </Screen>
  );
}

function HourRow({ hour, lang, first }: { hour: WeatherHour; lang: string; first: boolean }) {
  const t = useT();
  const label = first
    ? t('dayNow')
    : new Intl.DateTimeFormat(localeOf(lang as never), { hour: '2-digit', minute: '2-digit' }).format(new Date(hour.time));
  return (
    <div className={`flex items-center gap-3 px-4 py-2.5 ${first ? 'bg-accent-soft/40' : ''}`}>
      <span className="w-14 shrink-0 text-caption tabular-nums text-ink-2">{label}</span>
      <span className="flex size-6 shrink-0 items-center justify-center">
        <Icon name={weatherIcon(hour.code)} size={22} className="block text-accent" />
      </span>
      <span className="min-w-0 flex-1 text-body-secondary text-ink">{Math.round(hour.temp)}°C</span>
      {hour.rain > 0 ? (
        <span className="flex shrink-0 items-center gap-1 text-caption text-accent">
          <Icon name="water_drop" size={15} />{hour.rain}%
        </span>
      ) : null}
      <span className="w-12 shrink-0 text-right text-caption text-ink-2">{formatDateTime(hour.time, lang as never).split(', ').pop()}</span>
    </div>
  );
}
