import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuthorPosts, useUserProfile, type Post } from '@/core/social/api';
import { useRelation, type RelationState } from '@/core/social/friends';
import { useAvatar } from '@/core/social/useAvatar';
import { useAttachment } from '@/core/social/useAttachment';
import { PhotoViewer } from '@/core/social/PhotoViewer';
import { ShareButton } from '@/core/social/ShareButton';

import { useCancelFriendRequest, useRemoveFriend, useRequestFriend, useRespondFriendRequest } from '@/core/social/friendsMutations';
import { useSession } from '@/app/session';
import { useI18n, useT } from '@/shared/i18n';
import { formatDayMonth } from '@/shared/i18n/date';
import { openTelegramLink } from '@/shared/telegram/sdk';
import { AppHeader, Avatar, Banner, Card, Chip, EmptyState, Icon, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { ReportButton } from '@/core/moderation/ReportButton';

/**
 * A person's profile: their own account or someone else's.
 *
 * The header carries the facts that make a person recognisable at a glance:
 * photo, name, when they joined, and the three counts the server already has.
 * A single status chip says where the two of you stand, and one row of actions
 * holds everything you can actually do. The gallery below stays a three-column
 * grid, with a small badge telling a photo post from a text one.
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
  const [avatarViewer, setAvatarViewer] = useState<string>();
  const fullAvatar = useAvatar(id, status === 'ready' && avatarViewer === id, 'full');
  const friendship = relation.data?.state ?? 'none';
  const friendBusy = requestFriend.isPending || cancelRequest.isPending || respondRequest.isPending || removeFriend.isPending;
  const friendFailed = () => feedback(t('saveFailed'), 'error');

  return <Screen header={<AppHeader title={t('profile')} onBack={() => navigate('/feed')}
    trailing={person && !person.is_me && status === 'ready' && !profile.isError
      ? <ReportButton kind="user" targetId={person.id} targetName={person.public_name} compact /> : undefined} />} bottomSpace>
    <div className="flex flex-col gap-3 pt-3">
      {status === 'outside' ? <Banner tone="warning" icon="info" title={t('openInTelegram')} /> : null}
      {profile.isLoading ? <ProfileSkeleton /> : null}
      {profile.isError ? <Banner tone="danger" icon="error" title={t('profileUnavailable')} action={<button type="button" onClick={() => void profile.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
      {person && !profile.isError && status === 'ready' ? <>
        <Card className="gap-3 p-4">
          <div className="flex items-start gap-3">
            {avatar ? <button type="button" aria-label={`${t('postPhoto')}: ${person.public_name}`}
              className="motion-tap shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
              onClick={() => setAvatarViewer(person.id)}>
              <Avatar key={avatar} photoUrl={avatar} name={person.public_name} size={72} />
            </button> : <Avatar name={person.public_name} size={72} />}
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 className="break-words text-headline-md text-ink [overflow-wrap:anywhere]">{person.public_name}</h2>
              {person.username ? <p className="text-caption text-accent [overflow-wrap:anywhere]">@{person.username}</p> : null}
              <p className="pt-0.5 text-caption text-ink-2">
                {t('profileJoined')} {formatDayMonth(person.joined_at, lang)} {new Date(person.joined_at).getFullYear()}
              </p>
            </div>
          </div>
          <StatusChip isMe={person.is_me} state={friendship} />

          <div className="flex rounded-xl bg-neutral-soft/40 py-2.5">
            {person.friends_visible || person.is_me ? (
              <button type="button" onClick={() => navigate(`/people/${id}/friends`)} className="min-w-0 flex-1 active:opacity-60">
                <Stat value={person.friends_count} label={t('profileFriends')} />
              </button>
            ) : (
              <div className="min-w-0 flex-1"><Stat value={person.friends_count} label={t('profileFriends')} /></div>
            )}
            <div className="w-px bg-line" aria-hidden="true" />
            <div className="min-w-0 flex-1"><Stat value={person.posts_count} label={t('profilePosts')} /></div>
          </div>

          <FriendActions
            personId={person.id}
            isMe={person.is_me}
            state={friendship}
            telegramUrl={person.telegram_url}
            busy={friendBusy}
            onEdit={() => navigate('/profile')}
            onAdd={() => requestFriend.mutate(undefined, { onError: friendFailed })}
            onCancel={() => cancelRequest.mutate(undefined, { onError: friendFailed })}
            onAccept={() => respondRequest.mutate(true, { onError: friendFailed })}
            onDecline={() => respondRequest.mutate(false, { onError: friendFailed })}
            onRemove={() => removeFriend.mutate(undefined, { onError: friendFailed })}
          />
        </Card>
        {avatar && avatarViewer === person.id ? <PhotoViewer src={fullAvatar ?? avatar}
          label={`${t('postPhoto')}: ${person.public_name}`} onClose={() => setAvatarViewer(undefined)} /> : null}

        {posts.isLoading ? (
          <div className="grid grid-cols-3 gap-1">
            {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="aspect-square w-full rounded-lg" />)}
          </div>
        ) : null}
        {posts.isError && !posts.isFetchNextPageError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void posts.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
        {posts.data?.length === 0 ? <EmptyState icon="photo_album" title={t('profileNoPosts')} /> : null}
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

/** One of the three counts under the name. */
function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-1 text-center">
      <span className="text-headline-md tabular-nums text-ink">{value}</span>
      <span className="text-caption text-ink-2">{label}</span>
    </div>
  );
}

/** The one chip that says how the viewer and this person stand. */
function StatusChip({ isMe, state }: { isMe: boolean; state: RelationState }) {
  const t = useT();
  if (isMe) return <div><Chip tone="accent" icon="person">{t('profileOwn')}</Chip></div>;
  if (state === 'friends') return <div><Chip tone="success" icon="group">{t('profileFriends')}</Chip></div>;
  if (state === 'outgoing') return <div><Chip tone="neutral" icon="schedule">{t('friendRequested')}</Chip></div>;
  if (state === 'incoming') return <div><Chip tone="warning" icon="group_add">{t('friendIncoming')}</Chip></div>;
  if (state === 'blocked') return <div><Chip tone="danger" icon="block">{t('friendBlocked')}</Chip></div>;
  return <div><Chip tone="neutral" icon="person_outline">{t('profileNotFriends')}</Chip></div>;
}

/**
 * One row of actions. A person owns their own profile, so friendship controls
 * make no sense there: editing and sharing take their place.
 */
function FriendActions({ personId, isMe, state, telegramUrl, busy, onEdit, onAdd, onCancel, onAccept, onDecline, onRemove }: {
  personId: string;
  isMe: boolean;
  state: RelationState;
  telegramUrl: string | null;
  busy: boolean;
  onEdit: () => void;
  onAdd: () => void;
  onCancel: () => void;
  onAccept: () => void;
  onDecline: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  if (isMe) {
    return (
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onEdit} className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-body-secondary-strong text-btn-text">
          <Icon name="edit" size={18} />{t('edit')}
        </button>
        <ShareButton payload={`feed_profile_${personId}`} />
      </div>
    );
  }
  if (state === 'blocked') return null;
  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">
        <FriendAction
          state={state}
          busy={busy}
          onAdd={onAdd}
          onCancel={onCancel}
          onAccept={onAccept}
          onDecline={onDecline}
          onRemove={onRemove}
        />
      </div>
      <button
        type="button"
        disabled={!telegramUrl}
        onClick={() => { if (telegramUrl) openTelegramLink(telegramUrl); }}
        className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent-soft px-2 text-caption font-semibold text-accent disabled:opacity-50"
      >
        <Icon name="send" size={17} />{t('profileTelegram')}
      </button>
      <ShareButton payload={`feed_profile_${personId}`} />
    </div>
  );
}

/** Placeholder shaped like the real header and gallery, so the swap does not jump. */
function ProfileSkeleton() {
  return (
    <Card className="gap-3 p-4" aria-hidden="true">
      <div className="flex items-start gap-3">
        <Skeleton className="size-[72px] shrink-0 rounded-full" />
        <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-28" />
        </div>
      </div>
      <Skeleton className="h-7 w-28 rounded-full" />
      <Skeleton className="h-14 w-full rounded-xl" />
      <Skeleton className="h-11 w-full rounded-xl" />
      <div className="grid grid-cols-3 gap-1">
        {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="aspect-square w-full rounded-lg" />)}
      </div>
    </Card>
  );
}

/**
 * One square in the gallery: the photo when the post has one, the first lines
 * of the text otherwise. A small badge tells which is which at a glance.
 */
function PostTile({ post, onOpen }: { post: Post; onOpen: () => void }) {
  const { url, holder } = useAttachment(post.attachment, undefined, post.audience === 'public' ? 'public' : 'restricted');
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={post.body.slice(0, 60)}
      className="relative aspect-square w-full overflow-hidden rounded-lg bg-neutral-soft/60 text-left active:opacity-80"
    >
      {post.attachment ? (
        <>
          <span ref={holder as never} className="block size-full">
            {url ? <img src={url} alt="" className="size-full object-cover" loading="lazy" decoding="async" /> : null}
          </span>
          <span className="absolute bottom-1 right-1 flex size-5 items-center justify-center rounded-md bg-black/45 text-white">
            <Icon name="photo_camera" size={13} />
          </span>
        </>
      ) : (
        <>
          <span className="flex size-full items-center justify-center text-outline-variant"><Icon name="article" size={28} /></span>
          <span className="line-clamp-2 absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/45 to-transparent p-1.5 text-caption text-white">
            {post.body}
          </span>
        </>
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
    <button type="button" disabled={busy} onClick={onAdd} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-body-secondary-strong text-btn-text disabled:opacity-50">
      <Icon name="person_add" size={18} />{t('friendAdd')}
    </button>
  );
}
