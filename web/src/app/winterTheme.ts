import { createContext, useEffect, useState } from 'react';
import { onAppActivityChange } from '../../../shared/miniapp';
import { deviceStorage } from '@/shared/telegram/sdk';
import { holidayYear } from './newYear';

const key = 'srunal.winter';
const preference = () => deviceStorage.get(key) !== 'off';
const season = () => holidayYear(new Date());

export function useWinterTheme() {
  const [year, setYear] = useState(season);
  const [enabled, setEnabled] = useState(preference);

  useEffect(() => {
    let timer: number;
    function refresh() {
      setYear(season());
      const midnight = new Date().setHours(24, 0, 0, 0);
      timer = window.setTimeout(refresh, Math.max(0, midnight - Date.now()) + 100);
    }
    const stop = onAppActivityChange(active => {
      window.clearTimeout(timer);
      if (active) refresh();
    });
    return () => { stop(); window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (year) void deviceStorage.restore(key, false)?.then(() => setEnabled(preference()));
  }, [year]);

  return { year, enabled, change(value: boolean) {
    deviceStorage.set(key, value ? 'on' : 'off');
    setEnabled(value);
  } };
}

export const WinterContext = createContext<ReturnType<typeof useWinterTheme> | null>(null);
