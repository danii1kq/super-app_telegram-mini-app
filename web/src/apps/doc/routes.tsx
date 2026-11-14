import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { DocOrderPage } from './pages/DocOrderPage';
import { initData, tg } from '@/shared/telegram/sdk';
import { Skeleton } from '@/shared/ui';

export default function DocRoutes() {
  return <Routes><Route path="deadline/:number" element={<DocOrderPage />} /><Route path="*" element={<DocgenRedirect />} /></Routes>;
}

function DocgenRedirect() {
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
