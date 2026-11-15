import { useEffect, useState } from 'react';
import { onAppActivityChange } from '../../../shared/miniapp';

/** Display clocks sleep with the Mini App; server timestamps remain authoritative. */
export function useNow(interval = 1000, enabled = true): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number | undefined;
    const stop = onAppActivityChange(active => {
      window.clearInterval(timer);
      timer = undefined;
      if (active) {
        setNow(Date.now());
        if (enabled) timer = window.setInterval(() => setNow(Date.now()), interval);
      }
    });
    return () => { stop(); window.clearInterval(timer); };
  }, [interval, enabled]);
  return now;
}
