import { useNavigate } from 'react-router-dom';
import { useTinderMatches, useUnmatch } from '../api';
import { CardPhoto } from '../components';
import { telegramContact } from '../contact';
import { openTelegramLink } from '@/shared/telegram/sdk';
import { AppHeader, Avatar, Banner, Card, EmptyState, Icon, Screen, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';

/** The list of mutual likes, with a way to talk or to unmatch. */
export function MatchesPage() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const matches = useTinderMatches();
  const unmatch = useUnmatch();

  return (
    <Screen header={<AppHeader title={t('tinderMatches')} onBack={() => navigate('/apps/tinder')} leadingIcon="groups" />}>
      <div className="flex flex-col gap-2 pt-3">
        {matches.isLoading ? <><Skeleton className="h-16 w-full rounded-xl" /><Skeleton className="h-16 w-full rounded-xl" /></> : null}
        {matches.isError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void matches.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
        {matches.data?.length === 0 ? <EmptyState icon="groups" title={t('tinderNoMatches')} /> : null}
        {matches.data?.map((match) => {
          const url = telegramContact(match.username);
          return (
            <Card key={match.id} className="gap-2 p-3">
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => navigate(`/apps/tinder/u/${match.partner_id}`)} className="h-14 w-14 shrink-0 overflow-hidden rounded-xl">
                  {match.has_photo ? <CardPhoto userId={match.partner_id} name={match.name} version={match.photo_version ?? ''} height="h-14" /> : <Avatar name={match.name} size={56} />}
                </button>
                <button type="button" onClick={() => navigate(`/apps/tinder/u/${match.partner_id}`)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-body-strong text-ink">{match.name}</span>
                  {match.username ? <span className="block truncate text-caption text-ink-2">@{match.username}</span> : null}
                </button>
                {url ? (
                  <button type="button" onClick={() => openTelegramLink(url)} className="flex min-h-11 items-center gap-1 rounded-xl bg-accent-soft px-3 text-caption font-semibold text-accent"><Icon name="send" size={16} />{t('profileTelegram')}</button>
                ) : null}
              </div>
              <button type="button" onClick={() => unmatch.mutate(match.id, { onError: () => feedback(t('error'), 'error') })} className="min-h-11 self-start text-caption text-ink-2">{t('tinderUnmatch')}</button>
            </Card>
          );
        })}
      </div>
    </Screen>
  );
}
