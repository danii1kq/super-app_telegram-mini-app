import { LoadingFrame } from '../ui/LoadingFrame';
import { launchDestination } from '@/app/launch';
import { startParam } from '@/shared/telegram/sdk';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { deviceStorage } from '@/shared/telegram/sdk';
import type ru from './ru';

export type Lang = 'ru' | 'kk' | 'en';
export type DictKey = keyof typeof ru;
type Dictionary = Record<DictKey, string>;
const LANG_KEY = 'srunal.lang';

const loaders = {
  ru: () => import('./ru'),
  kk: () => import('./kk'),
  en: () => import('./en'),
};
const pending = new Map<Lang, Promise<{ default: Dictionary }>>();

function dictionary(lang: Lang) {
  let request = pending.get(lang);
  if (!request) {
    request = loaders[lang]();
    pending.set(lang, request);
    void request.catch(() => pending.delete(lang));
  }
  return request;
}

export function preloadLanguage() {
  void initialDictionary().catch(() => {});
}

async function initialDictionary() {
  const read = deviceStorage.restore(LANG_KEY, false);
  if (read) await read;
  const lang = loadLang();
  const { default: dict } = await dictionary(lang);
  return { lang, dict };
}

interface I18nValue {
  lang: Lang;
  setLang: (next: Lang) => Promise<boolean>;
  t: (key: DictKey) => string;
}

const I18nContext = createContext<I18nValue>({
  lang: 'ru',
  setLang: async () => false,
  t: () => '',
});

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

export function useT(): (key: DictKey) => string {
  return useContext(I18nContext).t;
}

function loadLang(): Lang {
  const raw = deviceStorage.get(LANG_KEY);
  return raw === 'kk' || raw === 'en' || raw === 'ru' ? raw : 'ru';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(loadLang);
  const [active, setActive] = useState<{ lang: Lang; dict: Dictionary }>();
  const [failed, setFailed] = useState(false);
  const choice = useRef(0);

  useEffect(() => {
    let live = true;
    document.documentElement.lang = initial;
    const selection = choice.current;
    void initialDictionary().then(result => {
      if (live && choice.current === selection) {
        document.documentElement.lang = result.lang;
        setActive(result);
      }
    }, () => {
      if (live) setFailed(true);
    });
    return () => { live = false; };
  }, [initial]);

  const setLang = useCallback(async (next: Lang) => {
    const change = ++choice.current;
    const { default: dict } = await dictionary(next);
    if (change !== choice.current) return false;
    deviceStorage.set(LANG_KEY, next);
    document.documentElement.lang = next;
    setActive({ lang: next, dict });
    return true;
  }, []);

  const t = useCallback((key: DictKey) => active?.dict[key] ?? '', [active]);
  const value = useMemo(() => ({ lang: active?.lang ?? initial, setLang, t }), [active?.lang, initial, setLang, t]);

  if (!active) {
    const path = window.location.pathname;
    return <LoadingFrame path={(path === '/' || path === '/feed') ? launchDestination(startParam()) ?? path : path} label="SruNal">
      {failed ? <button type="button" className="min-h-11 rounded-xl bg-surface px-4 text-ink" onClick={() => window.location.reload()}>
        {{ ru: 'Повторить', kk: 'Қайталау', en: 'Retry' }[initial]}
      </button> : undefined}
    </LoadingFrame>;
  }
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
