import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { Icon, SecondaryButton } from '@/shared/ui';
import { feedKeys, type Post } from './api';

export function DiscussionWatch({ postId, watching }: { postId: string; watching: boolean }) {
  const t = useT();
  const { me } = useSession();
  const cache = useQueryClient();
  const path = `/posts/${postId}/watch`;
  const change = useMutation({
    mutationFn: (enabled: boolean) => api<{ watching: boolean }>(path, { method: enabled ? 'PUT' : 'DELETE' }),
    onSuccess: result => {
      cache.setQueryData<Post>(feedKeys.post(postId), previous => previous && { ...previous, watching: result.watching });
      void cache.invalidateQueries({ queryKey: ['watched-discussions', me?.id] });
    },
  });
  return <div>
    <SecondaryButton disabled={change.isPending} onClick={() => change.mutate(!watching)}>
      <Icon name={watching ? 'notifications_off' : 'notifications'} size={18} />
      {t(watching ? 'discussionUnwatch' : 'discussionWatch')}
    </SecondaryButton>
    {change.isError && <p role="alert" className="text-caption text-danger">{t('saveFailed')}</p>}
  </div>;
}
