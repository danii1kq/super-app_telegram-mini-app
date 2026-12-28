import { useContext } from 'react';
import { WinterContext } from '@/app/winterTheme';
import { countdown } from '@/app/newYear';
import { useI18n } from '@/shared/i18n';
import { useNow } from '@/shared/useNow';
import './newYear.css';

const labels = {
  ru: { until: 'До Нового года', greeting: 'С Новым годом!', units: ['дн.', 'ч', 'мин', 'сек'] },
  kk: { until: 'Жаңа жылға дейін', greeting: 'Жаңа жыл құтты болсын!', units: ['күн', 'сағ', 'мин', 'сек'] },
  en: { until: 'Until New Year', greeting: 'Happy New Year!', units: ['days', 'hrs', 'min', 'sec'] },
};

export function NewYearCard() {
  const winter = useContext(WinterContext);
  return winter?.enabled && winter.year ? <Clock year={winter.year} /> : null;
}

function Clock({ year }: { year: number }) {
  const { lang } = useI18n();
  const copy = labels[lang];
  const now = useNow(1000, Date.now() < +new Date(year, 0, 1));
  const left = countdown(year, now);
  return <section className="new-year md:col-span-2">
    <h2>{left ? copy.until : copy.greeting}</h2>
    {left ? <div role="timer" className="grid grid-cols-4 gap-[clamp(6px,2.5vw,16px)]">
      {[left.days, left.hours, left.minutes, left.seconds].map((value, i) => <div key={i} className="text-center">
        <strong>{String(value).padStart(2, '0')}</strong>
        <span className="block text-caption">{copy.units[i]}</span>
      </div>)}
    </div> : <strong>{year}</strong>}
  </section>;
}
