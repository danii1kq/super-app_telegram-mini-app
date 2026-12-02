type LocalStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type NativeStore = NonNullable<TelegramWebApp['DeviceStorage']>;

/** Keep synchronous reads for the WebView copy. A native-only key is restored on demand. */
export function createDeviceStorage(local: () => LocalStore, native: () => NativeStore | undefined) {
  const fallback = new Map<string, string | null>();
  const pending = new Map<string, { promise: Promise<void>; finish: () => void; accountScoped: boolean }>();

  function get(key: string): string | null {
    try {
      const value = local().getItem(key);
      if (value !== null) return value;
    } catch { /* A private WebView may disable localStorage. */ }
    return fallback.get(key) ?? null;
  }

  function restore(key: string, accountScoped = true): Promise<void> | undefined {
    if (!key || get(key) !== null || fallback.has(key)) return;
    const store = native();
    if (!store) return;
    const existing = pending.get(key);
    if (existing) return existing.promise;
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    const finish = () => {
      clearTimeout(timer);
      pending.delete(key);
      resolve();
    };
    // An old or interrupted Telegram bridge may never call back.
    const timer = setTimeout(() => {
      fallback.set(key, null);
      finish();
    }, 1500);
    pending.set(key, { promise, finish, accountScoped });
    try {
      store.getItem(key, (error, value) => {
        if (pending.get(key)?.promise !== promise) return;
        if (!error && typeof value === 'string' && get(key) === null) {
          try { local().setItem(key, value); } catch { fallback.set(key, value); }
        } else {
          if (get(key) === null) fallback.set(key, null);
        }
        finish();
      });
    } catch {
      fallback.set(key, null);
      finish();
    }
    return promise;
  }

  function set(key: string, value: string) {
    pending.get(key)?.finish();
    const store = native();
    try {
      local().setItem(key, value);
      fallback.delete(key);
    } catch {
      if (store) fallback.set(key, value);
    }
    try { store?.setItem(key, value); } catch { /* Keep the local copy. */ }
  }

  function remove(key: string) {
    pending.get(key)?.finish();
    fallback.set(key, null);
    try { local().removeItem(key); } catch { /* See get(). */ }
    try { native()?.removeItem(key); } catch { /* See get(). */ }
  }

  function cancelAccountReads() {
    for (const read of pending.values()) {
      if (read.accountScoped) read.finish();
    }
  }

  return { get, restore, set, remove, cancelAccountReads };
}
