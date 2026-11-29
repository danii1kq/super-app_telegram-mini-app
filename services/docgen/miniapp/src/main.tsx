import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { applyThemeMode } from './app/theme';
import { deviceStorage } from './telegram/sdk';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { I18nProvider } from './i18n';
import './index.css';
import { installPreloadRecovery } from '../../../../shared/miniapp';

installPreloadRecovery();

// Restore callback-based Telegram storage before reading the theme, language or
// wizard draft. localStorage remains the synchronous fast path.
void deviceStorage.restore().finally(() => {
  applyThemeMode();
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <I18nProvider>
        <ToastProvider>
          <BrowserRouter basename="/docgen">
            <App />
          </BrowserRouter>
        </ToastProvider>
      </I18nProvider>
    </ErrorBoundary>
  </StrictMode>,
  );
});
