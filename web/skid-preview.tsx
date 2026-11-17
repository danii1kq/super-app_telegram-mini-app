// Local, public-price preview. Production uses the authenticated SruNal shell.
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './src/app/AppShell';
import { CataloguePage } from './src/apps/CataloguePage';
import { SkidHomePage } from './src/apps/skid/SkidHomePage';
import { I18nProvider } from './src/shared/i18n';
import { ToastProvider } from './src/shared/ui/toast';
import { initTheme, applyThemeMode } from './src/app/theme';
import './src/styles/index.css';

if (!import.meta.env.DEV) throw new Error('Development preview only');
initTheme();
const scheme = new URLSearchParams(window.location.search).get('theme');
if (scheme === 'light' || scheme === 'dark') {
  applyThemeMode(scheme);
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}><I18nProvider><ToastProvider>
    <MemoryRouter initialEntries={['/apps/skid']}><Routes><Route element={<AppShell />}>
      <Route path="/apps/skid" element={<SkidHomePage />} /><Route path="*" element={<CataloguePage />} />
    </Route></Routes></MemoryRouter>
  </ToastProvider></I18nProvider></QueryClientProvider>,
);
