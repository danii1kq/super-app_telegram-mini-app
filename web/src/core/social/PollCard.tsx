import { useId, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api, ApiError, getSessionGeneration, isCurrentSession } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { Icon, PrimaryButton, SecondaryButton } from '@/shared/ui';
import { feedKeys, type FeedPageData, type Poll, type Post } from './api';

type VoterPage = { items: { id: string; name: string }[]; next_after: string | null };

function Voters({ postId, index }: { postId: string; index: number }) {
  const { t } = useI18n();
  const { me } = useSession();
  const voters = useInfiniteQuery({
    queryKey: ['poll-voters', me?.id, postId, index],
    queryFn: ({ pageParam, signal }) => api<VoterPage>(`/posts/${postId}/poll/voters?option=${index}&after=${pageParam}`, { signal }),
    initialPageParam: '',
    getNextPageParam: page => page.next_after ?? undefined,
    staleTime: 0,
    gcTime: 0,
    enabled: Boolean(me),
  });
  const items = voters.data?.pages.flatMap(page => page.items) ?? [];
  return <div className="rounded-lg border border-line px-3 py-2 text-body-secondary" onClick={event => event.stopPropagation()}>
    {voters.isPending && <p role="status">{t('loading')}</p>}
    {voters.isError && <SecondaryButton onClick={() => void (voters.isFetchNextPageError ? voters.fetchNextPage() : voters.refetch())}>{t('retry')}</SecondaryButton>}
    {voters.isSuccess && !items.length && <p>{t('pollNoVoters')}</p>}
    {!voters.isError && <ul>{items.map(person => <li key={person.id}>
      <Link className="inline-flex min-h-11 items-center text-accent" to={`/people/${person.id}`}>{person.name}</Link>
    </li>)}</ul>}
    {voters.hasNextPage && !voters.isError && <SecondaryButton disabled={voters.isFetching} onClick={() => void voters.fetchNextPage()}>{t('loadMore')}</SecondaryButton>}
  </div>;
}

export default function PollCard({ postId, poll }: { postId: string; poll: Poll }) {
  const { t, lang } = useI18n();
  const cache = useQueryClient();
  const radio = useId();
  const [selection, setSelection] = useState<number[]>();
  const [voterOption, setVoterOption] = useState<number>();
  const selected = selection ?? poll.my_choices;
  const locked = poll.closed || !poll.closes_at && poll.version > 0;
  const vote = useMutation({
    mutationFn: () => api<Poll>(`/posts/${postId}/poll/vote`, { method: 'PUT', body: { choices: selected, version: poll.version } }),
    onSuccess: async next => {
      const generation = getSessionGeneration();
      const keys = [feedKeys.all, feedKeys.authorPostsAll, feedKeys.post(postId)];
      await Promise.all(keys.map(queryKey => cache.cancelQueries({ queryKey })));
      if (!isCurrentSession(generation)) return;
      const update = (post: Post) => post.id === postId ? { ...post, poll: next } : post;
      for (const queryKey of keys.slice(0, 2)) {
        cache.setQueriesData<InfiniteData<FeedPageData>>({ queryKey }, data => data && ({
          ...data, pages: data.pages.map(page => ({ ...page, posts: page.posts.map(update) })),
        }));
      }
      cache.setQueryData<Post>(feedKeys.post(postId), previous => previous && update(previous));
      void cache.invalidateQueries({ queryKey: ['poll-voters'] });
      setSelection(undefined);
    },
    onError: error => {
      if (!(error instanceof ApiError) || ![403, 404, 409].includes(error.status)) return;
      void Promise.all([feedKeys.all, feedKeys.authorPostsAll, feedKeys.post(postId)].map(queryKey => cache.invalidateQueries({ queryKey })));
    },
  });
  const changed = selected.length !== poll.my_choices.length || selected.some(index => !poll.my_choices.includes(index));
  const pick = (index: number) => {
    vote.reset();
    setSelection(poll.multiple ? selected.includes(index) ? selected.filter(value => value !== index) : [...selected, index] : [index]);
  };
  return <section aria-label={t('pollTitle')} className="relative z-10 mt-3 space-y-2 rounded-xl border border-line bg-page p-3">
    <h3 className="break-words text-body-strong">{poll.question}</h3>
    <p className="text-caption text-ink-2">{t(poll.voter_visibility === 'anonymous' ? 'pollAnonymous' : poll.voter_visibility === 'author' ? 'pollNamedAuthor' : 'pollNamedReaders')}
      {poll.closes_at && <> · {t(poll.closed ? 'pollClosed' : 'pollDeadline')} <time dateTime={poll.closes_at}>{formatDateTime(poll.closes_at, lang)}</time></>}
    </p>
    <div className="space-y-2">
      {poll.options.map((option, index) => <div key={option}>
        <div className="flex items-center rounded-lg border border-line bg-surface">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3">
            <input className="accent-accent" name={radio} type={poll.multiple ? 'checkbox' : 'radio'}
              checked={selected.includes(index + 1)} disabled={locked || vote.isPending} onChange={() => pick(index + 1)} />
            <span className="flex-1 break-words [overflow-wrap:anywhere]">{option}</span>
            {poll.counts && <span className="shrink-0 tabular-nums">{poll.counts[index] ?? 0}</span>}
          </label>
          {poll.can_see_voters && <button type="button" className="grid size-11 shrink-0 place-items-center text-accent"
            aria-label={`${t('pollVoters')} · ${option}`} aria-expanded={voterOption === index + 1}
            onClick={() => setVoterOption(voterOption === index + 1 ? undefined : index + 1)}><Icon name="group" size={20} /></button>}
        </div>
        {poll.can_see_voters && voterOption === index + 1 && <Voters postId={postId} index={voterOption} />}
      </div>)}
    </div>
    {!poll.counts && <p className="text-caption text-ink-2">{t(poll.results_after_close ? 'pollResultsAtClose' : 'pollResultsAfterVote')}</p>}
    {!locked && <>
      <p className="text-caption text-ink-2">{t(poll.closes_at ? 'pollDatedHint' : 'pollUndatedHint')}</p>
      <PrimaryButton disabled={!changed || !selected.length || vote.isPending} progress={vote.isPending} onClick={() => vote.mutate()}>
        {t(poll.version ? 'pollChangeVote' : 'pollVote')}
      </PrimaryButton>
    </>}
    {vote.isError && <p role="alert" className="text-caption text-danger">
      {t(vote.error instanceof ApiError && vote.error.status === 409 ? 'pollVoteChanged' : 'saveFailed')}
    </p>}
  </section>;
}
