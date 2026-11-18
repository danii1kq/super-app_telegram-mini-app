import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useI18n, useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { useArtAction, useArtPages, useArtQuery } from './api';
import { ArtistLink, Dialog, Empty, ErrorMessage, More } from './components';
import { Artwork } from './Feed';
import { ArtTile } from './Gallery';
import { artPath, type Contest, type ContestFile, type Post } from './model';
import { ContestTaskFiles } from './ContestTaskFiles';

export function ContestsPage() {
  const t = useT(); const { lang } = useI18n(); const navigate = useNavigate(); const cache = useQueryClient(); const data = useArtPages<Contest>('/contests');
  const [creating, setCreating] = useState(false); const [title, setTitle] = useState(''); const [task, setTask] = useState(''); const [ends, setEnds] = useState('');
  const [files, setFiles] = useState<ContestFile[]>([]);
  const [filesBusy, setFilesBusy] = useState(false);
  const create = useMutation({ mutationFn: () => api<Contest>('/art/contests', { method: 'POST', body: { title, task, ends_at: new Date(ends).toISOString(), files: files.map(file => file.id) } }), onSuccess: async contest => { await cache.invalidateQueries({ queryKey: ['art'] }); navigate(`${artPath}/contests/${contest.id}`); } });
  const items = data.data?.pages.flatMap(page => page.items) ?? [];
  return <div className="art-page art-contests"><div className="art-section-heading"><h1>{t('artContests')}</h1><button type="button" className="art-button" onClick={() => setCreating(true)}><Icon name="add" />{t('artCreateContest')}</button></div><ErrorMessage error={data.error} />{data.isPending && <p role="status">{t('artLoading')}</p>}
    {!data.isPending && !data.error && !items.length && <Empty icon="star" title={t('artNoContests')} hint={t('artNoContestsHint')} />}
    {items.map(c => <Link to={`${artPath}/contests/${c.id}`} className="art-contest-card" key={c.id}><span className="art-eyebrow">{c.ended ? t('artEnded') : new Date(c.ends_at).toLocaleDateString(lang)}</span><h2>{c.title}</h2><p>{c.task}</p><span>{t('artEntries')}: {c.entries}</span><Icon name="arrow_forward" /></Link>)}
    <More hasMore={data.hasNextPage} busy={data.isFetchingNextPage} load={() => void data.fetchNextPage()} />
    {creating && <Dialog title={t('artCreateContest')} onClose={() => { if (!filesBusy && !create.isPending) setCreating(false); }}>
      <form className="art-form" onSubmit={event => { event.preventDefault(); if (!filesBusy && !create.isPending) create.mutate(); }}>
        <label>{t('artTitle')}<input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} required /></label>
        <label>{t('artContestTask')}<textarea value={task} onChange={e => setTask(e.target.value)} maxLength={2000} required /></label>
        <label>{t('artDeadline')}<input type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} required /></label>
        <ContestTaskFiles files={files} editable={!create.isPending} onChange={setFiles} onBusy={setFilesBusy} />
        <p className="art-hint">{t('artContestRules')}</p><ErrorMessage error={create.error} />
        <button type="submit" className="art-button" disabled={create.isPending || filesBusy}>{t(create.isPending ? 'artBusy' : 'artCreateContest')}</button>
      </form>
    </Dialog>}
  </div>;
}
export function ContestPage() {
  const { id } = useParams(); const { me } = useSession(); const t = useT(); const { lang } = useI18n(); const [entering, setEntering] = useState(false);
  const contest = useArtQuery<Contest>(`/contests/${id}`); const entries = useArtPages<Post>(`/feed?contest=${id}`); const own = useArtPages<Post>(`/feed?author=${me!.id}`); const action = useArtAction();
  const winner = useArtQuery<Post>(`/posts/${contest.data?.winner}`, !!contest.data?.ended && !!contest.data.winner);
  return <div className="art-page art-contest-detail"><ErrorMessage error={contest.error || entries.error} />{contest.isPending && <p role="status">{t('artLoading')}</p>}{contest.data && <>
    <div className="art-contest-intro"><span className="art-eyebrow">{t('artContests')} / {contest.data.ended ? t('artEnded') : new Date(contest.data.ends_at).toLocaleString(lang)}</span><h1>{contest.data.title}</h1><ArtistLink person={contest.data.author} /><p>{contest.data.task}</p><p className="art-hint">{t('artContestRules')}</p>{!contest.data.ended && <button type="button" className="art-button" onClick={() => setEntering(true)}>{t('artEnter')}</button>}</div>
    {(contest.data.files?.length > 0 || (contest.data.author.id === me?.id && !contest.data.ended)) &&
      <ContestTaskFiles files={contest.data.files ?? []} contestId={id} editable={contest.data.author.id === me?.id && !contest.data.ended} />}
    {contest.data.ended && winner.data && <section className="art-contest-winner"><h2>{t('artWinner')}</h2><ArtTile post={winner.data} /></section>}
    <h2>{t('artEntries')}</h2>{entries.data?.pages.flatMap(page => page.items).map(post => <Artwork key={post.id} post={post} contest={id} ended={contest.data!.ended} />)}
    <More hasMore={entries.hasNextPage} busy={entries.isFetchingNextPage} load={() => void entries.fetchNextPage()} />
    {entering && <Dialog title={t('artChooseEntry')} onClose={() => setEntering(false)}><ErrorMessage error={action.error || own.error} /><div className="art-entry-picker">{own.data?.pages.flatMap(page => page.items).map(post => <div key={post.id}><ArtTile post={post} /><button type="button" className="art-button" disabled={action.isPending} onClick={() => action.mutate({ path: `/contests/${id}/entry`, body: { post: post.id } }, { onSuccess: () => setEntering(false) })}>{t('artEnter')}</button></div>)}</div>{own.data?.pages[0]?.items.length === 0 && <Link className="art-button" to={`${artPath}/new`}>{t('artUploadFirst')}</Link>}<More hasMore={own.hasNextPage} busy={own.isFetchingNextPage} load={() => void own.fetchNextPage()} /></Dialog>}
  </>}</div>;
}
