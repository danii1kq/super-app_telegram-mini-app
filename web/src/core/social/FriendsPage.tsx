import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFriends, useFriendRequests } from '@/core/social/friends';
import { useAvatar } from '@/core/social/useAvatar';
import { useCancelFriendRequest, useRemoveFriend, useRespondFriendRequest } from '@/core/social/friendsMutations';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import {
  AppHeader, Avatar, Banner, Card, EmptyState, Icon, PrimaryButton, Screen, SecondaryButton, Segmented, Skeleton,
} from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';

type Tab = 'friends' | 'incoming' | 'outgoing';

/**
 * Friends: the accepted list, the requests waiting for an answer and the ones
 * the viewer sent. Every action goes through the server, which owns the state
 * and the version, so a stale screen cannot accept a newer request.
 */
export function FriendsPage() {
  const navigate = useNavigate();
  const t = useT();
  const { status } = useSession();
  const feedback = useFeedback();
  const [tab, setTab] = useState<Tab>('friends');
  const [query, setQuery] = useState('');

  const ready = status === 'ready';
  const friends = useFriends(query, ready && tab === 'friends');
  const incoming = useFriendRequests(false, ready && tab === 'incoming');
  const outgoing = useFriendRequests(true, ready && tab === 'outgoing');

  const pendingIncoming = incoming.data?.length ?? 0;

  return (
    <Screen header={<AppHeader title={t('friends')} onBack={() => navigate('/profile')} leadingIcon="group" />} bottomSpace>
      <div className="pt-2">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'friends', label: t('friendsTabFriends') },
            { value: 'incoming', label: pendingIncoming > 0 ? `${t('friendsTabIncoming')} (${pendingIncoming})` : t('friendsTabIncoming') },
            { value: 'outgoing', label: t('friendsTabOutgoing') },
          ]}
        />
      </div>

      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')} /></div> : null}

      {tab === 'friends' ? (
        <>
          <div className="pt-3">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('friendsSearch')}
              className="min-h-11 w-full rounded-xl border border-control-line bg-surface px-3 text-body text-ink outline-none placeholder:text-ink-2 focus:ring-2 focus:ring-accent"
            />
          </div>
          {friends.isLoading ? <Skeleton className="mt-3 h-16 w-full" /> : null}
          {friends.isError ? <div className="pt-3"><Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void friends.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /></div> : null}
          {friends.data?.length === 0 && !friends.isLoading ? (
            <EmptyState icon="group" title={t('friendsEmpty')} text={t('friendsEmptyHint')} />
          ) : null}
          <div className="flex flex-col gap-2 pt-3">
            {friends.data?.map((friend) => (
              <FriendRow key={friend.id} id={friend.id} name={friend.public_name} username={friend.username} />
            ))}
          </div>
          {friends.hasNextPage ? (
            <div className="pt-3">
              <PrimaryButton full onClick={() => void friends.fetchNextPage()} disabled={friends.isFetchingNextPage} progress={friends.isFetchingNextPage}>
                {t('loadMore')}
              </PrimaryButton>
            </div>
          ) : null}
        </>
      ) : null}

      {tab === 'incoming' ? (
        <>
          {incoming.isLoading ? <Skeleton className="mt-3 h-16 w-full" /> : null}
          {incoming.data?.length === 0 && !incoming.isLoading ? <EmptyState icon="mark_email_read" title={t('friendsNoIncoming')} /> : null}
          <div className="flex flex-col gap-2 pt-3">
            {incoming.data?.map((request) => (
              <RequestRow
                key={request.id}
                id={request.person.id}
                name={request.person.public_name}
                username={request.person.username}
                version={request.version}
                incoming
                onError={() => feedback(t('saveFailed'), 'error')}
              />
            ))}
          </div>
        </>
      ) : null}

      {tab === 'outgoing' ? (
        <>
          {outgoing.isLoading ? <Skeleton className="mt-3 h-16 w-full" /> : null}
          {outgoing.data?.length === 0 && !outgoing.isLoading ? <EmptyState icon="outbox" title={t('friendsNoOutgoing')} /> : null}
          <div className="flex flex-col gap-2 pt-3">
            {outgoing.data?.map((request) => (
              <RequestRow
                key={request.id}
                id={request.person.id}
                name={request.person.public_name}
                username={request.person.username}
                version={request.version}
                onError={() => feedback(t('saveFailed'), 'error')}
              />
            ))}
          </div>
        </>
      ) : null}
    </Screen>
  );
}

function FriendRow({ id, name, username }: { id: string; name: string; username?: string }) {
  const navigate = useNavigate();
  const t = useT();
  const feedback = useFeedback();
  const remove = useRemoveFriend(id);
  const avatar = useAvatar(id);
  const [confirming, setConfirming] = useState(false);

  return (
    <Card className="gap-2 p-3">
      <button type="button" onClick={() => navigate(`/people/${id}`)} className="flex min-h-11 items-center gap-3 text-left">
        <Avatar photoUrl={avatar} name={name} size={44} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-body-strong text-ink [overflow-wrap:anywhere]">{name}</span>
          {username ? <span className="block break-words text-caption text-ink-2">@{username}</span> : null}
        </span>
        <Icon name="chevron_right" size={20} className="text-ink-2" />
      </button>
      {confirming ? (
        <div className="flex gap-2">
          <SecondaryButton onClick={() => setConfirming(false)} full>{t('cancel')}</SecondaryButton>
          <PrimaryButton
            full
            progress={remove.isPending}
            onClick={() => remove.mutate(undefined, {
              onSuccess: () => setConfirming(false),
              onError: () => feedback(t('saveFailed'), 'error'),
            })}
          >
            {t('friendsRemove')}
          </PrimaryButton>
        </div>
      ) : (
        <SecondaryButton onClick={() => setConfirming(true)} full>{t('friendsRemove')}</SecondaryButton>
      )}
    </Card>
  );
}

function RequestRow({ id, name, username, version, incoming = false, onError }: {
  id: string;
  name: string;
  username?: string;
  version: number;
  incoming?: boolean;
  onError: () => void;
}) {
  const navigate = useNavigate();
  const t = useT();
  const respond = useRespondFriendRequest(id, version);
  const cancel = useCancelFriendRequest(id);
  const avatar = useAvatar(id);
  const busy = respond.isPending || cancel.isPending;

  return (
    <Card className="gap-2 p-3">
      <button type="button" onClick={() => navigate(`/people/${id}`)} className="flex min-h-11 items-center gap-3 text-left">
        <Avatar photoUrl={avatar} name={name} size={44} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-body-strong text-ink [overflow-wrap:anywhere]">{name}</span>
          {username ? <span className="block break-words text-caption text-ink-2">@{username}</span> : null}
        </span>
      </button>
      {incoming ? (
        <div className="flex gap-2">
          <SecondaryButton full disabled={busy} onClick={() => respond.mutate(false, { onError })}>{t('friendsDecline')}</SecondaryButton>
          <PrimaryButton full progress={respond.isPending} disabled={busy} onClick={() => respond.mutate(true, { onError })}>{t('friendsAccept')}</PrimaryButton>
        </div>
      ) : (
        <SecondaryButton full disabled={busy} onClick={() => cancel.mutate(undefined, { onError })}>{t('friendsCancel')}</SecondaryButton>
      )}
    </Card>
  );
}
