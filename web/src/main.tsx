import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './app/App';
import { launchDestination } from './app/launch';
import { retryQueryOnce } from './shared/api/client';
import { SessionProvider } from './app/session';
import { I18nProvider, preloadLanguage } from './shared/i18n';
import { ToastProvider } from './shared/ui/toast';
import { bootstrapTelegram, startParam, tg } from './shared/telegram/sdk';
import { initTheme } from './app/theme';
import './styles/index.css';
import { installPreloadRecovery, onAppActivityChange } from '../../shared/miniapp';
import { clearAttachmentCache, recheckVisibleAttachments } from './core/social/attachmentCache';

installPreloadRecovery();
focusManager.setEventListener(onFocus => onAppActivityChange(active => {
  onFocus(active);
  if (active) recheckVisibleAttachments();
}));
window.addEventListener('pagehide', clearAttachmentCache);
window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload();
});

tg?.ready();
tg?.expand();

bootstrapTelegram();
initTheme();
preloadLanguage();

const { pathname } = window.location;
const destination = pathname === '/' || pathname === '/feed' ? launchDestination(startParam()) : undefined;
if (destination) {
  window.history.replaceState(window.history.state, '', destination);
}
if (/^\/posts\//.test(window.location.pathname)) {
  // Download the detail screen while login runs. Its data still requires a session.
  void import('./core/social/PostPage').catch(() => {});
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: retryQueryOnce,
      refetchOnWindowFocus: false,
      staleTime: 15_000,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <I18nProvider>
          <ToastProvider>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </ToastProvider>
        </I18nProvider>
      </SessionProvider>
    </QueryClientProvider>
  </StrictMode>,
);
