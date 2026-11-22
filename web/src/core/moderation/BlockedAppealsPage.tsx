import { useInfiniteQuery } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { Banner, PrimaryButton, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { AppealAction, Appeals, blockedRequest } from './Appeals';
import { DecisionCard, type DecisionPage } from './PersonalModerationPage';

export function BlockedAppealsPage({ appealId = '' }: { appealId?: string }) {
  const t = useT();
  const { retry } = useSession();
  const history = useInfiniteQuery({
    queryKey: ['moderation', 'blocked-ban'],
    queryFn: ({ pageParam }) => blockedRequest<DecisionPage>('ban', pageParam),
    initialPageParam: '',
    getNextPageParam: page => page.next || undefined,
    retry: false,
  });
  return <Screen>
    <section className="mx-auto flex w-full max-w-[580px] flex-col gap-3">
      <h1 className="text-headline-lg">{t('myBan')}</h1>
      <PrimaryButton onClick={retry}>{t('appealCheckAccess')}</PrimaryButton>
      {history.isError && <Banner tone="warning" icon="info" title={t('appealAuthError')} />}
      {history.isPending && <Skeleton className="h-32 rounded-xl" />}
      {history.data?.pages.flatMap(page => page.items).map(item =>
        <DecisionCard item={item} key={item.id}><AppealAction item={item} blocked /></DecisionCard>)}
      {history.hasNextPage && <SecondaryButton disabled={history.isFetching} onClick={() => void history.fetchNextPage()}>{t('loadMore')}</SecondaryButton>}
      {history.isSuccess && <>
        <h2 className="text-headline-md">{t('appeals')}</h2>
        <Appeals mode="blocked" appealId={appealId} />
      </>}
    </section>
  </Screen>;
}
