import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clearAttachmentCache } from '@/core/social/attachmentCache';
import {
  advanceSessionGeneration, api, ApiError, clearSessionToken, getSessionGeneration,
  setSessionToken, setUnauthorizedHandler,
} from '@/shared/api/client';
import { deviceStorage, initData, isMiniApp, startParam, telegramUser } from '@/shared/telegram/sdk';
import { feedOptions, postOptions } from '@/core/social/api';
import { clearPrivateQueries, SessionGeneration } from './sessionLifecycle';
import type { AppId } from './registry';

/**
 * Session: one Telegram-verified login per Mini App launch. The token lives in
 * memory only; a reload performs a fresh verified login.
 */

export interface Me {
  id: string;
  public_name: string;
  username?: string;
  photo_url?: string;
  friends_visible: boolean;
  role: 'user' | 'moderator' | 'admin';
  lang: 'ru' | 'kk' | 'en';
  theme: 'auto' | 'light' | 'dark';
  timezone: string;
  pinned_apps?: AppId[];
  sruzen_access?: boolean;
  rules?: RulesState;
}

export type RulesScope = 'srunal' | 'art';
interface RulesState {
  srunal: number;
  art: number;
  required_srunal: number;
  required_art: number;
}

export function needsRules(me: Me | null, scope: RulesScope): boolean {
  return !!me?.rules && me.rules[scope] < me.rules[`required_${scope}`];
}

interface SessionValue {
  me: Me | null;
  status: 'loading' | 'ready' | 'error' | 'outside' | 'blocked';
  error?: string;
  retry: () => void;
  logout: () => void;
  acceptRules: (scope: RulesScope, version: number) => Promise<void>;
  savePinnedApps: (pinned_apps: AppId[]) => Promise<void>;
}

const SessionContext = createContext<SessionValue>({
  me: null,
  status: 'loading',
  retry: () => {},
  logout: () => {},
  acceptRules: async () => {},
  savePinnedApps: async () => {},
});

export function useSession(): SessionValue {
  return useContext(SessionContext);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient();
  const [me, setMe] = useState<Me | null>(null);
  const [status, setStatus] = useState<SessionValue['status']>('loading');
  const [error, setError] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const lifecycle = useRef(new SessionGeneration());
  const userId = me?.id;

  const resetSession = useCallback(() => {
    deviceStorage.cancelAccountReads();
    lifecycle.current.next();
    advanceSessionGeneration();
    clearAttachmentCache();
    clearSessionToken();
    clearPrivateQueries(cache);
  }, [cache]);

  const login = useCallback(async () => {
    resetSession();
    const generation = lifecycle.current.current;
    setMe(null);
    setStatus('loading');
    setError(undefined);
    const signed = initData();
    if (!signed) {
      // Outside Telegram (browser preview) the dev login keeps the app usable.
      // The server mounts it only with SRUNAL_DEV_INSECURE_KEYS=1.
      if (import.meta.env.DEV) {
        try {
          const response = await api<{ token: string; me: Me }>('/auth/dev', {
            method: 'POST',
            body: { name: 'Разработчик' },
          });
          if (!lifecycle.current.isCurrent(generation) || !setSessionToken(response.token, generation)) return;
          setMe(response.me);
          setStatus('ready');
          return;
        } catch {
          if (lifecycle.current.isCurrent(generation)) setStatus('outside');
          return;
        }
      }
      if (lifecycle.current.isCurrent(generation)) setStatus('outside');
      return;
    }
    try {
      const response = await api<{ token: string; me: Me }>('/auth/telegram', {
        method: 'POST',
        body: { init_data: signed },
      });
      if (!lifecycle.current.isCurrent(generation) || !setSessionToken(response.token, generation)) return;
      if (!needsRules(response.me, 'srunal')) {
        const path = window.location.pathname;
        const detail = /^\/posts\/([1-9][0-9]{0,18})\/?$/.exec(path);
        if (detail?.[1]) {
          void cache.prefetchQuery(postOptions(detail[1]));
        } else if (!startParam() && !window.location.search && (path === '/' || path === '/feed')) {
          void cache.prefetchInfiniteQuery(feedOptions());
        }
      }
      setMe(response.me);
      setStatus('ready');
    } catch (err) {
      if (!lifecycle.current.isCurrent(generation)) return;
      if (err instanceof ApiError && err.code === 'account_blocked') {
        resetSession();
        setMe(null);
        setStatus('blocked');
        setError(undefined);
        return;
      }
      setError(err instanceof ApiError ? err.message : 'loginFailed');
      setStatus('error');
    }
  }, [cache, resetSession]);

  useEffect(() => {
    void login();
  }, [login, attempt]);

  useEffect(() => {
    // No dependency on t: the handler only needs to clear the session, and a
    // changing t would re-register it on every render and drop the state.
    setUnauthorizedHandler((generation) => {
      if (generation !== getSessionGeneration() || !lifecycle.current.isCurrent(lifecycle.current.current)) return;
      resetSession();
      setMe(null);
      setStatus('error');
      setError('sessionExpired');
    });
    return () => setUnauthorizedHandler(undefined);
  }, [resetSession]);

  useEffect(() => () => {
    resetSession();
  }, [resetSession]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const logout = useCallback(() => {
    resetSession();
    setMe(null);
    setStatus('outside');
    setError(undefined);
  }, [resetSession]);

  const acceptRules = useCallback(async (scope: RulesScope, version: number) => {
    const generation = lifecycle.current.current;
    const userId = me?.id;
    const rules = await api<RulesState>(`/me/rules/${scope}`, { method: 'PUT', body: { version } });
    if (!lifecycle.current.isCurrent(generation)) return;
    setMe(current => current?.id === userId && current ? { ...current, rules } : current);
  }, [me?.id]);
  const savePinnedApps = useCallback(async (pinned_apps: AppId[]) => {
    if (!userId) return;
    const generation = lifecycle.current.current;
    await api('/me/settings', { method: 'PATCH', body: { pinned_apps } });
    if (!lifecycle.current.isCurrent(generation)) return;
    setMe(current => current?.id === userId ? { ...current, pinned_apps } : current);
  }, [userId]);
  const value = useMemo(
    () => ({ me, status, error, retry, logout, acceptRules, savePinnedApps }),
    [me, status, error, retry, logout, acceptRules, savePinnedApps],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** True when the app runs inside Telegram with a signed payload. */
export function useInsideTelegram(): boolean {
  return isMiniApp();
}

export function useTelegramName(): string {
  const user = telegramUser();
  return user?.first_name ?? '';
}
