import { useEffect, useId, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api, ApiError, getSessionGeneration, isCurrentSession } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { copyText } from '@/shared/telegram/sdk';
import { Icon, PrimaryButton, SecondaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { feedKeys, stampPoll, type Poll } from './api';
import { applyPolls, retryPollDeadline, watchPollDeadline } from './pollDeadlines';
import { sharedDestination } from './shareLinks';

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
  const feedback = useFeedback();
  const radio = useId();
  const node = useRef<HTMLElement>(null);
  const [deadlineState, setDeadlineState] = useState('waiting');
  const [selection, setSelection] = useState<number[]>();
  const [voterOption, setVoterOption] = useState<number>();
  const deadline = poll.local_deadline ?? Date.parse(poll.closes_at ?? '');
  const expired = !poll.closed && (deadlineState !== 'waiting' || deadline <= Date.now());
  const closed = poll.closed || expired;
  const selected = closed ? poll.my_choices : selection ?? poll.my_choices;
  const locked = closed || !poll.closes_at && poll.version > 0;
  useEffect(() => {
    if (!node.current || poll.closed || !Number.isFinite(deadline)) return;
    setDeadlineState('waiting');
    return watchPollDeadline(cache, node.current, postId, deadline, setDeadlineState);
  }, [cache, deadline, poll.closed, postId]);
  const vote = useMutation({
    mutationFn: (_generation: number) => api<Poll>(`/posts/${postId}/poll/vote`, { method: 'PUT', body: { choices: selected, version: poll.version } }),
    onSuccess: async (next, generation) => {
      if (!isCurrentSession(generation)) return;
      const keys = [feedKeys.all, feedKeys.authorPostsAll, feedKeys.post(postId)];
      await Promise.all(keys.map(queryKey => cache.cancelQueries({ queryKey })));
      if (!isCurrentSession(generation)) return;
      applyPolls(cache, new Map([[postId, stampPoll(next)]]));
      void cache.invalidateQueries({ queryKey: ['poll-voters'] });
      setSelection(undefined);
    },
    onError: (error, generation) => {
      if (!isCurrentSession(generation)) return;
      if (!(error instanceof ApiError) || ![403, 404, 409].includes(error.status)) return;
      void Promise.all([feedKeys.all, feedKeys.authorPostsAll, feedKeys.post(postId)].map(queryKey => cache.invalidateQueries({ queryKey })));
    },
  });
  const changed = selected.length !== poll.my_choices.length || selected.some(index => !poll.my_choices.includes(index));
  const pick = (index: number) => {
    vote.reset();
    setSelection(poll.multiple ? selected.includes(index) ? selected.filter(value => value !== index) : [...selected, index] : [index]);
  };
  return <section ref={node} aria-label={t('pollTitle')} className="relative z-10 mt-3 space-y-2 rounded-xl border border-line bg-page p-3">
    <h3 className="break-words text-body-strong">{poll.question}</h3>
    <p className="text-caption text-ink-2">{t(poll.voter_visibility === 'anonymous' ? 'pollAnonymous' : poll.voter_visibility === 'author' ? 'pollNamedAuthor' : 'pollNamedReaders')}
      {poll.closes_at && <> · {t(closed ? 'pollClosed' : 'pollDeadline')} <time dateTime={poll.closes_at}>{formatDateTime(poll.closes_at, lang)}</time></>}
    </p>
    <div className="space-y-2">
      {poll.options.map((option, index) => <div key={option}>
        <div className="flex items-center rounded-lg border border-line bg-surface">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3">
            <input className="accent-accent" name={radio} type={poll.multiple ? 'checkbox' : 'radio'}
              checked={selected.includes(index + 1)} disabled={locked || vote.isPending} onChange={() => pick(index + 1)} />
            <span className="flex-1 break-words [overflow-wrap:anywhere]">{option}</span>
            {poll.counts && !expired && <span className="shrink-0 tabular-nums">{poll.counts[index] ?? 0}</span>}
          </label>
          {poll.can_see_voters && !expired && <button type="button" className="grid size-11 shrink-0 place-items-center text-accent"
            aria-label={`${t('pollVoters')} · ${option}`} aria-expanded={voterOption === index + 1}
            onClick={() => setVoterOption(voterOption === index + 1 ? undefined : index + 1)}><Icon name="group" size={20} /></button>}
        </div>
        {poll.can_see_voters && !expired && voterOption === index + 1 && <Voters postId={postId} index={voterOption} />}
      </div>)}
    </div>
    {!closed && !poll.counts && <p className="text-caption text-ink-2">{t(poll.results_after_close ? 'pollResultsAtClose' : 'pollResultsAfterVote')}</p>}
    {expired && (deadlineState === 'failed'
      ? <div role="alert" className="flex flex-wrap items-center gap-2 text-body-secondary">{t('error')}
          <SecondaryButton onClick={() => node.current && retryPollDeadline(cache, node.current)}>{t('retry')}</SecondaryButton>
        </div>
      : <p role="status" className="text-caption text-ink-2">{t('loading')}</p>)}
    {poll.closed && <SecondaryButton onClick={() => {
      const path = sharedDestination(`feed_post_${postId}`);
      if (path) void copyText(new URL(path, window.location.origin).href).then(
        () => feedback(t('splitLinkCopied')), () => feedback(t('saveFailed'), 'error'),
      );
    }}>{t('pollCopyResults')}</SecondaryButton>}
    {!locked && <>
      <p className="text-caption text-ink-2">{t(poll.closes_at ? 'pollDatedHint' : 'pollUndatedHint')}</p>
      <PrimaryButton disabled={!changed || !selected.length || vote.isPending} progress={vote.isPending} onClick={() => {
        if (!(deadline <= Date.now())) vote.mutate(getSessionGeneration());
      }}>
        {t(poll.version ? 'pollChangeVote' : 'pollVote')}
      </PrimaryButton>
    </>}
    {vote.isError && <p role="alert" className="text-caption text-danger">
      {t(vote.error instanceof ApiError && vote.error.status === 409 ? 'pollVoteChanged' : 'saveFailed')}
    </p>}
  </section>;
}
