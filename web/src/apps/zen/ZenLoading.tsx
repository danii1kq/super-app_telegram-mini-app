import { useNavigate } from 'react-router-dom';
import { useT } from '@/shared/i18n';
import { AppHeader, Screen, Skeleton } from '@/shared/ui';

export function ZenLoading() {
  const navigate = useNavigate();
  const t = useT();
  return <Screen header={<AppHeader title="SruZen" leadingIcon="chat_bubble" onBack={() => navigate('/apps')} />}>
    <div role="status" aria-label={t('loading')} className="mx-auto grid w-full max-w-3xl gap-4 py-4">
      <div aria-hidden="true" className="grid gap-3">
        <Skeleton className="h-4 w-28 rounded-md" />
        <Skeleton className="h-12 w-3/4 rounded-2xl" />
        <Skeleton className="ms-auto h-10 w-1/2 rounded-2xl" />
        <Skeleton className="h-14 w-2/3 rounded-2xl" />
      </div>
    </div>
  </Screen>;
}
