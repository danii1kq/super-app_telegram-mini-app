import { ApiError } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { AppHeader, Banner, Screen, SecondaryButton, Skeleton } from '@/shared/ui';

export function receiptUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404 || error.status === 410);
}

export function ReceiptLoadState({ unavailable, error, retry, back, backLabel }: {
  unavailable: boolean; error: Error | null; retry: () => void; back: () => void; backLabel: string;
}) {
  const t = useT();
  return <Screen header={<AppHeader title={t('receiptTitle')} onBack={back} />}>
    <div className="flex flex-col gap-3 pt-3">
      {unavailable ? <>
        <Banner tone="info" icon="receipt_long" title={t('receiptUnavailable')} />
        <SecondaryButton onClick={back}>{backLabel}</SecondaryButton>
      </> : error ? <Banner tone="warning" icon="error" title={error instanceof ApiError && error.retryAt ? error.message : t('retryConnection')}
        action={<SecondaryButton onClick={retry}>{t('retry')}</SecondaryButton>} /> :
        <div role="status" aria-label={t('loading')} className="grid gap-3">
          <Skeleton className="h-5 w-28" /><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" />
        </div>}
    </div>
  </Screen>;
}
