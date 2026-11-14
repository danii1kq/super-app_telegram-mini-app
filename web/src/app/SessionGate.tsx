import { useQuery } from '@tanstack/react-query';
import { useSession } from './session';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { openTelegramLink } from '@/shared/telegram/sdk';
import { AppHeader, EmptyState, PrimaryButton, Screen, Skeleton } from '@/shared/ui';

export function SessionGate() {
  const { status, error, retry } = useSession();
  const t = useT();
  const config = useQuery({
    queryKey: ['public-config'],
    queryFn: () => api<{ bot_url: string }>('/config'),
    enabled: status === 'outside' || status === 'error',
  });
  return <Screen header={<AppHeader title="SruNal" leadingIcon="apps" />}>
    {status === 'loading' ? <Skeleton className="mt-4 h-28 w-full" /> : <EmptyState
      icon={status === 'outside' ? 'send' : 'error'}
      title={t(status === 'outside' ? 'openInTelegram' : 'loginFailed')}
      text={status === 'outside' ? t('feedOutside') : error === 'sessionExpired' ? t('sessionExpired') : error}
      action={<div className="flex flex-col gap-3">
        {status === 'error' ? <PrimaryButton onClick={retry}>{t('retry')}</PrimaryButton> : null}
        {config.data?.bot_url ? <PrimaryButton onClick={() => openTelegramLink(config.data!.bot_url)}>{t('openBot')}</PrimaryButton> : null}
      </div>}
    />}
  </Screen>;
}
