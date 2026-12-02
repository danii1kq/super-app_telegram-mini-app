import { deviceStorage, tg, versionAtLeast } from '@/shared/telegram/sdk';

/**
 * Interface theme: follow Telegram (default) or force light/dark.
 *
 * "auto"  - follows Telegram’s light or dark scheme;
 * "light" - fixed light palette even if Telegram is dark;
 * "dark"  - fixed dark palette.
 *
 * The choice is stored on the device and applied through data-scheme on <html>;
 * the CSS resolves the semantic tokens per scheme. applyThemeMode is called both
 * at start and on every change, so the switch takes effect immediately.
 */

export type ThemeMode = 'auto' | 'light' | 'dark';

export const THEME_KEY = 'srunal.theme';

export function loadThemeMode(): ThemeMode {
  const raw = deviceStorage.get(THEME_KEY);
  return raw === 'light' || raw === 'dark' || raw === 'auto' ? raw : 'auto';
}

export function saveThemeMode(mode: ThemeMode): void {
  deviceStorage.set(THEME_KEY, mode);
}

/** Resolves the mode to a concrete scheme ("auto" follows Telegram). */
export function resolveScheme(mode: ThemeMode = loadThemeMode()): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (tg?.colorScheme === 'dark') return 'dark';
  if (tg?.colorScheme === 'light') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyThemeMode(mode: ThemeMode = loadThemeMode()): void {
  const scheme = resolveScheme(mode);
  document.documentElement.dataset.scheme = scheme;
  document.documentElement.dataset.themeMode = mode;

  const telegramBackground = mode === 'auto' && scheme === 'dark' ? tg?.themeParams?.secondary_bg_color : undefined;
  const background = getComputedStyle(document.documentElement).getPropertyValue('--app-bg').trim();
  // The browser chrome follows the scheme even outside Telegram.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', background);

  if (!tg) return;

  const bar = telegramBackground && versionAtLeast('7.0') ? 'secondary_bg_color' : background;
  try {
    if (versionAtLeast('6.1')) {
      tg.setHeaderColor(bar);
      tg.setBackgroundColor(bar);
    }
    if (versionAtLeast('7.10')) {
      tg.setBottomBarColor?.(bar);
    }
  } catch {
    /* older clients keep their defaults */
  }
}

/** Applies the stored theme and keeps "auto" in sync with Telegram and the OS. */
export function initTheme(): () => void {
  applyThemeMode();
  const restore = deviceStorage.restore(THEME_KEY, false);
  if (restore) void restore.then(() => applyThemeMode());

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemChange = () => {
    if (loadThemeMode() === 'auto') applyThemeMode();
  };
  media.addEventListener('change', onSystemChange);

  const client = tg;
  if (!client) return () => media.removeEventListener('change', onSystemChange);

  const onThemeChanged = () => applyThemeMode();
  client.onEvent('themeChanged', onThemeChanged);
  return () => {
    media.removeEventListener('change', onSystemChange);
    client.offEvent('themeChanged', onThemeChanged);
  };
}
