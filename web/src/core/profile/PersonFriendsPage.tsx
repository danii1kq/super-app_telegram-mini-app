import { useNavigate, useParams } from 'react-router-dom';
import { usePersonFriends } from '@/core/social/api';
import { useAvatar } from '@/core/social/useAvatar';
import { AppHeader, Avatar, Banner, Card, EmptyState, Icon, Screen, Skeleton } from '@/shared/ui';
import { useT } from '@/shared/i18n';

/** The friends of one account, opened from the count on their profile. */
export function PersonFriendsPage() {
  const t = useT();
  const navigate = useNavigate();
  const { id = '' } = useParams();
  const friends = usePersonFriends(id);

  return (
    <Screen header={<AppHeader title={t('profileFriends')} onBack={() => navigate(`/people/${id}`)} leadingIcon="group" />}>
      <div className="flex flex-col gap-2 pt-3">
        {friends.isLoading ? <><Skeleton className="h-16 w-full rounded-xl" /><Skeleton className="h-16 w-full rounded-xl" /></> : null}
        {friends.isError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void friends.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
        {friends.data && !friends.data.visible ? <EmptyState icon="lock" title={t('friendsHidden')} text={t('friendsHiddenHint')} /> : null}
        {friends.data?.visible && friends.data.friends.length === 0 ? <EmptyState icon="group" title={t('friendsEmpty')} /> : null}
        {friends.data?.friends.map((person) => <FriendRow key={person.id} id={person.id} name={person.public_name} username={person.username} onOpen={() => navigate(`/people/${person.id}`)} />)}
      </div>
    </Screen>
  );
}

function FriendRow({ id, name, username, onOpen }: { id: string; name: string; username?: string; onOpen: () => void }) {
  const photo = useAvatar(id);
  return (
    <button type="button" onClick={onOpen} className="w-full text-left">
      <Card className="flex-row items-center gap-3 p-3">
        <Avatar photoUrl={photo} name={name} size={44} />
        <div className="min-w-0 flex-1">
          <span className="block truncate text-body-strong text-ink">{name}</span>
          {username ? <span className="block truncate text-caption text-ink-2">@{username}</span> : null}
        </div>
        <Icon name="chevron_right" size={20} className="shrink-0 text-ink-2" />
      </Card>
    </button>
  );
}
