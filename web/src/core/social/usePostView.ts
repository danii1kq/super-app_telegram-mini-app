import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { feedKeys } from './api';
import { useRecordView } from './mutations';
import { observePostView } from './feedObservers';

export function usePostView(postId: string, viewerId: string, enabled: boolean) {
  const element = useRef<HTMLElement>(null);
  const queryClient = useQueryClient();
  const record = useRecordView(postId, viewerId);
  const mutate = record.mutate;

  useEffect(() => {
    const target = element.current;
    if (!target || !enabled || queryClient.getQueryData(feedKeys.viewed(viewerId, postId))) return;
    return observePostView(target, onError => mutate(undefined, { onError }));
  }, [postId, viewerId, enabled, queryClient, mutate]);
  return element;
}
