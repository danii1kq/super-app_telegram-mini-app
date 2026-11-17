import { useNavigate, useParams } from 'react-router-dom';
import { useLike, usePass, useTinderCard } from '../api';
import { CardPhoto } from '../components';
import { telegramContact } from '../contact';
import { openTelegramLink } from '@/shared/telegram/sdk';
import { AppHeader, Avatar, Banner, Card, Chip, Icon, Screen, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';

/** One person's full card, opened from the deck, matches or likes. */
export function CardPage() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const { id = '' } = useParams();
  const card = useTinderCard(id);
  const like = useLike();
  const pass = usePass();

  const back = () => navigate('/apps/tinder');
  const item = card.data;

  return (
    <Screen header={<AppHeader title="SruTinder" onBack={back} leadingIcon="favorite" />}>
      <div className="pt-3">
        {card.isLoading ? <Skeleton className="h-96 w-full" /> : null}
        {card.isError ? <Banner tone="danger" icon="error" title={t('profileUnavailable')} action={<button type="button" onClick={back} className="min-h-11 font-semibold">{t('back')}</button>} /> : null}
        {item ? (
          <Card className="overflow-hidden p-0">
            {item.has_photo ? <CardPhoto userId={item.user_id} name={item.name} version={item.photo_version} /> : item.photo_url ? <img src={item.photo_url} alt={item.name} className="h-80 w-full object-cover" /> : (
              <div className="flex h-80 w-full items-center justify-center bg-neutral-soft"><Avatar name={item.name} size={112} /></div>
            )}
            <div className="flex flex-col gap-2 p-4">
              <div className="flex items-center gap-2">
                <span className="text-title-3 text-ink">{item.name}</span>
                {item.age ? <span className="text-body-lg text-ink-2">{item.age}</span> : null}
                {item.likes_you ? <Chip tone="success" icon="favorite">{t('tinderLikesYou')}</Chip> : null}
              </div>
              {item.username ? <span className="text-caption text-accent">@{item.username}</span> : null}
              {item.university ? <div className="text-caption text-ink-2">{item.university}</div> : null}
              {item.bio ? <p className="whitespace-pre-wrap pt-1 text-body-lg text-ink">{item.bio}</p> : null}
              <div className="flex items-center gap-2 pt-3">
                <button type="button" disabled={pass.isPending} onClick={() => pass.mutate(item.user_id, { onSuccess: back, onError: () => feedback(t('error'), 'error') })} className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-neutral-soft text-body-secondary-strong text-ink-2"><Icon name="close" size={20} />{t('tinderPass')}</button>
                <button type="button" disabled={like.isPending} onClick={() => like.mutate(item.user_id, { onSuccess: (result) => { if (result.matched) feedback(t('tinderMatch')); back(); }, onError: () => feedback(t('error'), 'error') })} className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent text-body-secondary-strong text-white"><Icon name="favorite" size={20} />{t('tinderLike')}</button>
              </div>
              {telegramContact(item.username) ? (
                <button type="button" onClick={() => openTelegramLink(telegramContact(item.username)!)} className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-accent-soft text-body-strong text-accent"><Icon name="send" size={18} />{t('profileTelegram')}</button>
              ) : null}
            </div>
          </Card>
        ) : null}
      </div>
    </Screen>
  );
}
