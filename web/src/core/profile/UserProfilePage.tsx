import { useNavigate, useParams } from 'react-router-dom';
import { useAuthorPosts, useUserProfile, type Post } from '@/core/social/api';
import { useRelation, type RelationState } from '@/core/social/friends';
import { useAvatar } from '@/core/social/useAvatar';
import { useAttachment } from '@/core/social/useAttachment';

import { useCancelFriendRequest, useRemoveFriend, useRequestFriend, useRespondFriendRequest } from '@/core/social/friendsMutations';
import { useSession } from '@/app/session';
import { useI18n, useT } from '@/shared/i18n';
import { formatDayMonth } from '@/shared/i18n/date';
import { openTelegramLink } from '@/shared/telegram/sdk';
import { AppHeader, Avatar, Banner, Card, Icon, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';

/**
 * A person's profile.
 *
 * The header is compact on purpose: a profile is a place to see what someone
 * published, not a card that fills the screen. The posts below are a three-column
 * grid of square previews, the way a gallery reads, and a tap opens the post.
 */
export function UserProfilePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const t = useT();
  const { lang } = useI18n();
  const { status } = useSession();
  const feedback = useFeedback();
  const profile = useUserProfile(id, status === 'ready');
  const posts = useAuthorPosts(id, status === 'ready' && Boolean(profile.data) && !profile.isError);
  const relation = useRelation(id, status === 'ready');
  const requestFriend = useRequestFriend(id);
  const cancelRequest = useCancelFriendRequest(id);
  const respondRequest = useRespondFriendRequest(id, relation.data?.version ?? 0);
  const removeFriend = useRemoveFriend(id);
  const person = profile.data;
  const avatar = useAvatar(id, status === 'ready');
  const friendship = relation.data?.state ?? 'none';
  const friendBusy = requestFriend.isPending || cancelRequest.isPending || respondRequest.isPending || removeFriend.isPending;
  const friendFailed = () => feedback(t('saveFailed'), 'error');

  return <Screen header={<AppHeader title={t('profile')} onBack={() => navigate('/feed')} />} bottomSpace>
    <div className="flex flex-col gap-3 pt-3">
      {status === 'outside' ? <Banner tone="warning" icon="info" title={t('openInTelegram')} /> : null}
      {profile.isLoading ? <Skeleton className="h-40 w-full" /> : null}
      {profile.isError ? <Banner tone="danger" icon="error" title={t('profileUnavailable')} action={<button type="button" onClick={() => void profile.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
      {person && !profile.isError && status === 'ready' ? <>
        <Card className="gap-3 p-4">
          <div className="flex items-center gap-3">
            <Avatar photoUrl={avatar} name={person.public_name} size={56} />
            <div className="min-w-0 flex-1">
              <h2 className="break-words text-headline-md text-ink [overflow-wrap:anywhere]">{person.public_name}</h2>
              <p className="break-words text-caption text-ink-2">
                {person.username ? `@${person.username} · ` : ''}
                {t('profileJoined')} {formatDayMonth(person.joined_at, lang)} {new Date(person.joined_at).getFullYear()}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <span className="block text-headline-md tabular-nums text-ink">{person.posts_count}</span>
              <span className="block text-caption text-ink-2">{t('profilePosts')}</span>
            </div>
          </div>

          {!person.is_me ? (
            <div className="flex flex-wrap items-center gap-2">
              <FriendAction
                state={friendship}
                busy={friendBusy}
                onAdd={() => requestFriend.mutate(undefined, { onError: friendFailed })}
                onCancel={() => cancelRequest.mutate(undefined, { onError: friendFailed })}
                onAccept={() => respondRequest.mutate(true, { onError: friendFailed })}
                onDecline={() => respondRequest.mutate(false, { onError: friendFailed })}
                onRemove={() => removeFriend.mutate(undefined, { onError: friendFailed })}
              />
              <button
                type="button"
                disabled={!person.telegram_url}
                onClick={() => { if (person.telegram_url) openTelegramLink(person.telegram_url); }}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-accent-soft px-3 text-body-secondary-strong text-accent disabled:opacity-50"
              >
                <Icon name="send" size={18} />{t('profileTelegram')}
              </button>
            </div>
          ) : null}
        </Card>

        {posts.isLoading ? (
          <div className="grid grid-cols-3 gap-1">
            {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="aspect-square w-full rounded-lg" />)}
          </div>
        ) : null}
        {posts.isError && !posts.isFetchNextPageError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void posts.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
        {posts.data?.length === 0 ? <p className="px-1 py-6 text-center text-body-secondary text-ink-2">{t('profileNoPosts')}</p> : null}
        {posts.data?.length ? (
          <div className="grid grid-cols-3 gap-1">
            {posts.data.map((post) => <PostTile key={post.id} post={post} onOpen={() => navigate(`/posts/${post.id}`)} />)}
          </div>
        ) : null}
        {posts.hasNextPage ? <SecondaryButton full onClick={() => void posts.fetchNextPage()} disabled={posts.isFetching}>{t(posts.isFetchNextPageError ? 'retry' : 'loadMore')}</SecondaryButton> : null}
      </> : null}
    </div>
  </Screen>;
}

/**
 * One square in the gallery: the photo when the post has one, the first lines of
 * the text otherwise. The box is square so a row never jumps.
 */
function PostTile({ post, onOpen }: { post: Post; onOpen: () => void }) {
  const { url, holder } = useAttachment(post.attachment);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={post.body.slice(0, 60)}
      className="relative aspect-square w-full overflow-hidden rounded-lg bg-neutral-soft/60 text-left active:opacity-80"
    >
      {post.attachment ? (
        <span ref={holder as never} className="block size-full">
          {url ? <img src={url} alt="" className="size-full object-cover" loading="lazy" decoding="async" /> : null}
        </span>
      ) : (
        <span className="line-clamp-4 block size-full p-2 text-caption text-ink">{post.body}</span>
      )}
    </button>
  );
}

/**
 * The friendship control: one primary action per state, so the screen never
 * offers "add" and "remove" at the same time. The server owns the state.
 */
function FriendAction({ state, busy, onAdd, onCancel, onAccept, onDecline, onRemove }: {
  state: RelationState;
  busy: boolean;
  onAdd: () => void;
  onCancel: () => void;
  onAccept: () => void;
  onDecline: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  if (state === 'self') return null;
  if (state === 'blocked') {
    return <p className="text-caption text-ink-2">{t('friendBlocked')}</p>;
  }
  if (state === 'friends') {
    return <SecondaryButton disabled={busy} onClick={onRemove}>{t('friendsRemove')}</SecondaryButton>;
  }
  if (state === 'outgoing') {
    return <SecondaryButton disabled={busy} onClick={onCancel}>{t('friendRequested')}</SecondaryButton>;
  }
  if (state === 'incoming') {
    return (
      <div className="flex gap-2">
        <SecondaryButton disabled={busy} onClick={onDecline}>{t('friendsDecline')}</SecondaryButton>
        <button type="button" disabled={busy} onClick={onAccept} className="flex min-h-11 items-center rounded-xl bg-accent px-4 text-body-secondary-strong text-btn-text disabled:opacity-50">{t('friendsAccept')}</button>
      </div>
    );
  }
  return (
    <button type="button" disabled={busy} onClick={onAdd} className="flex min-h-11 items-center rounded-xl bg-accent px-4 text-body-secondary-strong text-btn-text disabled:opacity-50">
      {t('friendAdd')}
    </button>
  );
}
