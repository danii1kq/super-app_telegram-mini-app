import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { initData, tg } from '@/shared/telegram/sdk';
import { Skeleton } from '@/shared/ui';

export default function DocRoutes() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const launch = new URLSearchParams({
      tgWebAppData: initData(),
      tgWebAppVersion: tg?.version ?? '6.0',
      tgWebAppPlatform: tg?.platform ?? 'web',
    });
    const path = pathname.replace(/^\/apps\/doc\/?/, '');
    window.location.replace(`/docgen/${path}${search}#${launch}`);
  }, [pathname, search]);
  return <Skeleton className="mx-4 mt-20 h-28" />;
}
