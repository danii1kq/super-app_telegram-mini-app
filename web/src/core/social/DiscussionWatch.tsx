import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { Icon, SecondaryButton } from '@/shared/ui';

export function DiscussionWatch({ postId }: { postId: string }) {
  const t = useT();
  const { me } = useSession();
  const cache = useQueryClient();
  const path = `/posts/${postId}/watch`;
  const queryKey = ['discussion-watch', me?.id, postId];
  const watch = useQuery({ queryKey, queryFn: ({ signal }) => api<{ watching: boolean }>(path, { signal }), enabled: !!me });
  const change = useMutation({
    mutationFn: (enabled: boolean) => api<{ watching: boolean }>(path, { method: enabled ? 'PUT' : 'DELETE' }),
    onSuccess: result => {
      cache.setQueryData(queryKey, result);
      void cache.invalidateQueries({ queryKey: ['watched-discussions', me?.id] });
    },
  });
  if (!me || watch.isPending) return null;
  if (watch.isError) return <SecondaryButton onClick={() => void watch.refetch()}>{t('discussionWatchRetry')}</SecondaryButton>;
  return <div>
    <SecondaryButton disabled={change.isPending} onClick={() => change.mutate(!watch.data?.watching)}>
      <Icon name={watch.data?.watching ? 'notifications_off' : 'notifications'} size={18} />
      {t(watch.data?.watching ? 'discussionUnwatch' : 'discussionWatch')}
    </SecondaryButton>
    {change.isError && <p role="alert" className="text-caption text-danger">{t('saveFailed')}</p>}
  </div>;
}
