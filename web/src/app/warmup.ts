const tabs: Record<string, () => Promise<unknown>> = {
  '/today': () => import('@/core/today/TodayPage'),
  '/calendar': () => import('@/apps/day/routes'),
  '/apps': () => import('@/apps/CataloguePage'),
  '/profile': () => import('@/core/profile/ProfilePage'),
};

export function warmTab(path: string) {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!navigator.onLine || connection?.saveData || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')) return;
  void tabs[path]?.().catch(() => { /* Navigation handles a failed import. */ });
}
