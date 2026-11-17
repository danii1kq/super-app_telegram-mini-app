import { useNavigate } from 'react-router-dom';
import { useTinderLikes } from '../api';
import { CardPhoto } from '../components';
import { AppHeader, Avatar, Banner, Card, EmptyState, Icon, Screen, Skeleton } from '@/shared/ui';
import { useT } from '@/shared/i18n';

/** People who liked the viewer and have not been liked back yet. */
export function LikesPage() {
  const t = useT();
  const navigate = useNavigate();
  const likes = useTinderLikes();

  return (
    <Screen header={<AppHeader title={t('tinderWhoLikedMe')} onBack={() => navigate('/apps/tinder')} leadingIcon="favorite" />}>
      <div className="flex flex-col gap-2 pt-3">
        {likes.isLoading ? <><Skeleton className="h-20 w-full rounded-xl" /><Skeleton className="h-20 w-full rounded-xl" /></> : null}
        {likes.isError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void likes.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
        {likes.data?.length === 0 ? <EmptyState icon="favorite" title={t('tinderNoLikes')} /> : null}
        {likes.data?.map((item) => (
          <button key={item.user_id} type="button" onClick={() => navigate(`/apps/tinder/u/${item.user_id}`)} className="w-full text-left">
            <Card className="gap-2 p-3">
              <div className="flex items-center gap-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl">
                  {item.has_photo ? <CardPhoto userId={item.user_id} name={item.name} height="h-14" /> : <Avatar name={item.name} size={56} />}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-body-strong text-ink">{item.name}</span>
                  <span className="line-clamp-2 text-caption text-ink-2">{item.bio}</span>
                </div>
                <Icon name="chevron_right" size={20} className="shrink-0 text-ink-2" />
              </div>
            </Card>
          </button>
        ))}
      </div>
    </Screen>
  );
}
