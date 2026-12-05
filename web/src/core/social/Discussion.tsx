import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { Comment as ArtComment, Page as ArtPage } from '@/apps/art/model';
import { useSession } from '@/app/session';
import { api, ApiError, retryQueryOnce } from '@/shared/api/client';
import { useI18n, useT } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { BackButton } from '@/shared/telegram/hooks';
import { showConfirm } from '@/shared/telegram/sdk';
import { Avatar, Banner, Icon, PrimaryButton, SecondaryButton, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { ReportButton } from '@/core/moderation/ReportButton';
import { feedKeys, type Comment } from './api';
import { PostAttachment, type DisplayAttachment } from './PostAttachment';
import { useAvatar } from './useAvatar';
import { ShareButton } from './ShareButton';
import { validShareId } from './shareLinks';

type Source = 'feed' | 'art';
type Author = { id: string; name: string; avatar?: string };
type Entry = {
  id: string;
  author: Author;
  body: string;
  created: string;
  replies: number;
  parentId?: string;
  attachment?: DisplayAttachment;
};
type Draft = { body: string; file: File | null; key?: string };
type Editor = { parent: Entry | null; listing: string };
type PinnedComment = { id: string; author_name: string; body: string };

async function readPage(source: Source, url: string, parent: string, cursor: string, signal?: AbortSignal, direct = false, focus = '') {
  const branch = Boolean(parent) && !direct;
  const query = new URLSearchParams(branch ? { view: 'branch', after: cursor } : { view: 'thread', before: cursor });
  if (parent) query.set('parent_id', parent);
  if (focus) {
    query.set('view', 'focus');
    query.set('comment_id', focus);
  }
  if (source === 'art') {
    const page = await api<ArtPage<ArtComment> & { next_after?: string }>(`${url}?${query}`, { signal });
    return {
      next: branch ? page.next_after : page.next,
      items: page.items.map((row): Entry => ({
        id: row.id, author: row.author, body: row.body, created: row.created_at,
        replies: row.reply_count ?? 0, attachment: row.attachment,
        parentId: row.reply_to_id ?? row.reply_to?.id,
      })),
    };
  }
  const page = await api<{ comments?: Comment[]; items?: Comment[]; next_before?: string; next_after?: string; pinned_comment?: PinnedComment }>(`${url}?${query}`, { signal });
  return {
    next: branch ? page.next_after : page.next_before,
    pinned: page.pinned_comment,
    items: (page.items ?? page.comments ?? []).map((row): Entry => ({
      id: row.id, author: { id: row.author_id, name: row.author_name }, body: row.body, created: row.created_at,
      replies: row.reply_count ?? 0, attachment: row.attachment,
      parentId: row.reply_to_id ?? row.reply_to?.id,
    })),
  };
}

interface DiscussionProps {
  source: Source;
  postId: string;
  enabled?: boolean;
  renderAuthor?: (author: Author) => ReactNode;
  canDeleteOthers?: boolean;
  markWatched?: boolean;
  canPin?: boolean;
}

interface Thread {
  source: Source;
  url: string;
  postId: string;
  path: Entry[];
  key: readonly unknown[];
  enabled: boolean;
  open: ReadonlySet<string>;
  recent: ReadonlyMap<string, { root: string; entry: Entry }>;
  toggle: (id: string) => void;
  select: (parent: Entry | null, listing: string, opener: HTMLButtonElement) => void;
  editor: Editor | null;
  form: ReactNode;
  renderAuthor?: DiscussionProps['renderAuthor'];
  canDelete: (authorId: string) => boolean;
  viewer?: string;
  remove: (id: string) => void;
  removing: boolean;
  sending: boolean;
  pin?: (id?: string) => void;
  pinPending: boolean;
}

export function Discussion({ source, postId, enabled = true, renderAuthor, canDeleteOthers = false, markWatched = false, canPin = false }: DiscussionProps) {
  const t = useT();
  const { me } = useSession();
  const cache = useQueryClient();
  const feedback = useFeedback();
  const url = `${source === 'art' ? '/art' : ''}/posts/${postId}/comments`;
  const key = source === 'art' ? ['art', me?.id, 'discussion', postId] : [...feedKeys.comments(postId), me?.id];
  const [params] = useSearchParams();
  const { state } = useLocation();
  const requested = params.get('comment') ?? '';
  const target = validShareId(requested) ? requested : '';
  const [dismissedFocus, setDismissedFocus] = useState('');
  const focus = useQuery({
    queryKey: [...key, 'focus', target],
    queryFn: ({ signal }) => readPage(source, url, '', '', signal, false, target),
    enabled: enabled && Boolean(me && target),
    retry: retryQueryOnce,
    refetchOnMount: markWatched ? 'always' : true,
  });
  const path = focus.isError ? [] : focus.data?.items ?? [];
  const focusRoot = path.length > 1 ? path[0]?.id ?? '' : '';
  const focused = path.at(-1)?.id ?? '';
  const markRead = markWatched && state?.pinnedJump !== true && focus.isFetchedAfterMount && focused === target;
  useEffect(() => {
    if (!focused) return;
    let row: HTMLElement | null = null;
    const frame = requestAnimationFrame(() => {
      row = document.getElementById('discussion-comment-' + focused);
      row?.scrollIntoView({ block: 'center' });
      row?.setAttribute('data-highlight', 'true');
      if (row && markRead && source === 'feed') {
        void api(`/posts/${postId}/watch/read`, { method: 'POST', body: { comment_id: focused } })
          .then(() => cache.invalidateQueries({ queryKey: ['watched-discussions', me?.id] }))
          .catch(() => { /* A failed mark keeps the reply unread. */ });
      }
    });
    const timer = window.setTimeout(() => row?.removeAttribute('data-highlight'), 3200);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      row?.removeAttribute('data-highlight');
    };
  }, [cache, focused, markRead, me?.id, postId, source]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [recent, setRecent] = useState<ReadonlyMap<string, { root: string; entry: Entry }>>(() => new Map());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [sending, setSending] = useState(false);
  const drafts = useRef(new Map<string, Draft>());
  const opener = useRef<HTMLButtonElement | null>(null);

  const select = (parent: Entry | null, listing: string, button: HTMLButtonElement) => {
    if (sending) return;
    opener.current = button;
    setEditor({ parent, listing });
  };
  const close = () => {
    const button = opener.current;
    setEditor(null);
    requestAnimationFrame(() => button?.focus({ preventScroll: true }));
  };
  const refreshPost = () => {
    if (source === 'art') {
      void cache.invalidateQueries({ queryKey: ['art', me?.id, `/posts/${postId}`] });
      void cache.invalidateQueries({
        queryKey: ['art', me?.id, 'pages'],
        predicate: query => String(query.queryKey.at(-1)).startsWith('/feed'),
        refetchType: 'none',
      });
    } else {
      void cache.invalidateQueries({ queryKey: feedKeys.post(postId) });
      void cache.invalidateQueries({ queryKey: feedKeys.all, refetchType: 'none' });
      void cache.invalidateQueries({ queryKey: feedKeys.authorPostsAll, refetchType: 'none' });
    }
  };
  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (!(await showConfirm(t('confirmDeleteComment')))) return false;
      await api(`${source === 'art' ? '/art' : ''}/comments/${id}`, { method: 'DELETE' });
      return true;
    },
    onSuccess: (deleted, id) => {
      if (!deleted) return;
      if (editor?.parent?.id === id) close();
      drafts.current.delete(id);
      setRecent(current => {
        const next = new Map(current);
        next.delete(id);
        for (const [key, row] of next) if (row.root === id || row.entry.parentId === id) next.delete(key);
        return next;
      });
      void cache.invalidateQueries({ queryKey: key });
      refreshPost();
    },
    onError: () => feedback(t('error'), 'error'),
  });
  const pin = useMutation({
    mutationFn: (id?: string) => api<void>(`/posts/${postId}/pinned-comment`,
      id ? { method: 'PUT', body: { comment_id: id } } : { method: 'DELETE' }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [...key, ''], exact: true }),
    onError: () => feedback(t('error'), 'error'),
  });

  const editing = editor?.parent?.id ?? '';
  const form = editor ? <Composer key={editing} source={source} url={url} target={editor}
    initial={drafts.current.get(editing)}
    onBusy={setSending}
    onDraft={draft => drafts.current.set(editing, draft)}
    onClose={close}
    onSaved={id => {
      const root = editor.listing || editing;
      if (editor.parent) {
        setOpen(current => new Set([...current, root]));
        void readPage(source, url, editing, '', undefined, true).then(page => {
          const entry = page.items.find(row => row.id === id);
          if (entry) setRecent(current => new Map(current).set(id, { root, entry }));
        }).catch(() => { /* The branch refresh below still loads saved replies. */ });
      }
      drafts.current.delete(editing);
      void cache.invalidateQueries({ queryKey: [...key, ''], exact: true });
      if (root) void cache.invalidateQueries({ queryKey: [...key, root], exact: true });
      refreshPost();
      close();
    }} /> : null;
  const thread: Thread = {
    source, postId, url, key, enabled: enabled && Boolean(me), path, recent, editor, form, select, renderAuthor,
    open: focusRoot && dismissedFocus !== target ? new Set([...open, focusRoot]) : open,
    canDelete: authorId => authorId === me?.id || canDeleteOthers, viewer: me?.id,
    removing: remove.isPending, sending, remove: id => remove.mutate(id),
    pin: source === 'feed' && canPin ? id => pin.mutate(id) : undefined,
    pinPending: pin.isPending,
    toggle: id => {
      const closingFocus = id === focusRoot && dismissedFocus !== target;
      if (closingFocus) setDismissedFocus(target);
      setOpen(current => {
        const next = new Set(current);
        if (closingFocus || next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
  };
  return <>
    {editor && !editor.parent ? form : <button type="button" disabled={sending} onClick={event => select(null, '', event.currentTarget)}
      className="motion-tap flex min-h-11 w-full items-center gap-2 rounded-xl bg-neutral-soft/60 px-3 text-left text-body text-ink-2">
      <Icon name="edit" size={18} className="text-accent" />{t('commentWrite')}
    </button>}
    {requested && (!target || focus.error instanceof ApiError && focus.error.status === 404) ?
      <Banner tone="warning" icon="info" title={t('materialUnavailable')} /> : null}
    {focus.isError && !(focus.error instanceof ApiError && focus.error.status === 404) ? <Banner tone="danger" icon="error"
      title={t('commentLoadFailed')} action={<button type="button" onClick={() => void focus.refetch()}>{t('retry')}</button>} /> : null}
    <Branch thread={thread} parent="" />
  </>;
}

function Branch({ thread, parent }: { thread: Thread; parent: string }) {
  const t = useT();
  const { state } = useLocation();
  const page = useInfiniteQuery({
    queryKey: [...thread.key, parent],
    queryFn: ({ pageParam, signal }) => readPage(thread.source, thread.url, parent, pageParam, signal),
    initialPageParam: '',
    getNextPageParam: last => last.next || undefined,
    enabled: thread.enabled,
  });
  const shared = parent ? thread.path[0]?.id === parent ? thread.path.slice(1) : [] : thread.path.slice(0, 1);
  if (page.isPending && !shared.length) return <Skeleton className="mt-2 h-12 rounded-xl" />;
  if (page.isError && !page.isFetchNextPageError && !shared.length) {
    return <Banner tone="danger" icon="error" title={t('commentLoadFailed')}
      action={<button type="button" onClick={() => void page.refetch()}>{t('retry')}</button>} />;
  }
  const entries = page.data?.pages.flatMap(part => part.items) ?? [];
  const pinned = !parent && !page.isError ? page.data?.pages[0]?.pinned : undefined;
  const known = new Set(entries.map(item => item.id));
  for (const entry of shared) {
    if (!known.has(entry.id)) {
      entries.push(entry);
      known.add(entry.id);
    }
  }
  const children = new Map<string, Entry[]>();
  if (parent) {
    for (const [id, row] of thread.recent) {
      if (row.root === parent && !known.has(id)) entries.push(row.entry);
    }
    for (const row of entries) {
      if (!row.parentId) continue;
      const siblings = children.get(row.parentId);
      if (siblings) siblings.push(row);
      else children.set(row.parentId, [row]);
    }
  }
  if (!entries.length) return <p className="py-2 text-caption text-ink-2">{t('commentEmpty')}</p>;

  return <div id={parent ? `replies-${parent}` : undefined}
    className="flex min-w-0 flex-col gap-2 pt-2">
    {pinned && <aside aria-label={t('commentPinned')} className="rounded-xl border border-line bg-surface p-3">
      <div className="flex items-center gap-2 text-caption font-semibold text-accent"><Icon name="push_pin" size={17} />{t('commentPinned')}</div>
      <p className="break-words text-body-secondary-strong">{pinned.author_name}</p>
      <p className="line-clamp-2 break-words text-body-secondary">{pinned.body || t('postPhoto')}</p>
      <Link to={`?comment=${pinned.id}`} state={{ ...state, pinnedJump: true }} className="inline-flex min-h-11 items-center text-accent"
        onClick={() => document.getElementById('discussion-comment-' + pinned.id)?.scrollIntoView({ block: 'center' })}>{t('commentOpenPinned')}</Link>
      {thread.pin && <button type="button" disabled={thread.pinPending} className="ms-3 min-h-11 text-accent"
        onClick={() => thread.pin?.()}>{t('commentUnpin')}</button>}
    </aside>}
    {parent ? <ReplyGroup thread={thread} childrenById={children} parent={parent} root={parent} depth={1} /> : entries.map(entry => <div key={entry.id} className="min-w-0">
      <CommentRow entry={entry} thread={thread} root="" pinAvailable={entry.id !== pinned?.id} />
      {thread.editor?.parent?.id === entry.id ? thread.form : null}
      {entry.replies > 0 && thread.open.has(entry.id) ? <Branch thread={thread} parent={entry.id} /> : null}
    </div>)}
    {page.hasNextPage ? <SecondaryButton onClick={() => void page.fetchNextPage()} disabled={page.isFetching}>
      {t(page.isFetchNextPageError ? 'retry' : parent ? 'moreReplies' : 'loadMore')}
    </SecondaryButton> : null}
  </div>;
}

function ReplyGroup({ thread, childrenById, parent, root, depth }: {
  thread: Thread; childrenById: ReadonlyMap<string, Entry[]>; parent: string; root: string; depth: number;
}) {
  const replies = childrenById.get(parent);
  if (!replies?.length) return null;
  return <ul className={`mt-2 flex min-w-0 list-none flex-col gap-2 ${depth <= 3 ? 'border-s border-line ps-2.5' : ''}`}>
    {replies.map(entry => <li key={entry.id} className="min-w-0">
      <CommentRow entry={entry} thread={thread} root={root} />
      {thread.editor?.parent?.id === entry.id ? thread.form : null}
      <ReplyGroup thread={thread} childrenById={childrenById} parent={entry.id} root={root} depth={depth + 1} />
    </li>)}
  </ul>;
}

function FeedAuthor({ author }: { author: Author }) {
  const photo = useAvatar(author.id);
  return <Link to={`/people/${author.id}`} className="flex min-h-11 min-w-0 items-center gap-2 text-body-secondary-strong text-ink">
    <Avatar photoUrl={photo} name={author.name} size={28} />
    <span className="break-words [overflow-wrap:anywhere]">{author.name}</span>
  </Link>;
}

function CommentRow({ entry, thread, root, pinAvailable = false }: { entry: Entry; thread: Thread; root: string; pinAvailable?: boolean }) {
  const t = useT();
  const { lang } = useI18n();
  const expanded = thread.open.has(entry.id);
  return <article id={'discussion-comment-' + entry.id} className="min-w-0 scroll-mt-16 rounded-xl bg-neutral-soft/40 px-3 pb-1 ring-accent data-[highlight=true]:ring-2">
    <div className="flex min-w-0 items-center justify-between gap-2">
      {thread.renderAuthor?.(entry.author) ?? <FeedAuthor author={entry.author} />}
      <time dateTime={entry.created} className="shrink-0 text-caption text-ink-2">{formatDateTime(entry.created, lang)}</time>
    </div>
    {entry.body ? <p className="whitespace-pre-wrap py-1 text-body-lg [overflow-wrap:anywhere]">{entry.body}</p> : null}
    {entry.attachment ? <PostAttachment attachment={entry.attachment} alt={t('postPhoto')}
      mediaPath={thread.source === 'art' ? `/art/comments/${entry.id}/image` : undefined} /> : null}
    <div className="flex flex-wrap items-center gap-x-3 text-body-secondary-strong">
      <button type="button" disabled={thread.sending} className="min-h-11 text-accent" onClick={event => thread.select(entry, root, event.currentTarget)}>
        {t('commentReply')}
      </button>
      {!root && entry.replies > 0 ? <button type="button" disabled={thread.sending} className="flex min-h-11 items-center gap-1 text-accent"
        aria-expanded={expanded} aria-controls={expanded ? `replies-${entry.id}` : undefined} onClick={() => thread.toggle(entry.id)}>
        <Icon name={expanded ? 'expand_less' : 'expand_more'} size={17} />{t('commentReplies')}
      </button> : null}
      {thread.canDelete(entry.author.id) ? <button type="button" disabled={thread.removing || thread.sending} className="min-h-11 text-danger"
        onClick={() => thread.remove(entry.id)}>{t('delete')}</button> : null}
      {thread.pin && pinAvailable && !entry.parentId && <button type="button" disabled={thread.pinPending} className="min-h-11 text-accent"
        onClick={() => thread.pin?.(entry.id)}>{t('commentPin')}</button>}
      <ShareButton payload={`${thread.source}_comment_${thread.postId}_${entry.id}`} />
      {thread.viewer && thread.viewer !== entry.author.id &&
        <ReportButton compact kind={thread.source === 'art' ? 'art_comment' : 'comment'} targetId={entry.id} targetName={entry.author.name} />}
    </div>
  </article>;
}

function Composer({ source, url, target, initial, onDraft, onBusy, onClose, onSaved }: {
  source: Source; url: string; target: Editor; initial?: Draft;
  onDraft: (draft: Draft) => void; onBusy: (busy: boolean) => void; onClose: () => void; onSaved: (id: string) => void;
}) {
  const t = useT();
  const feedback = useFeedback();
  const [draft, setDraft] = useState<Draft>(initial ?? { body: '', file: null });
  const [preview, setPreview] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  useEffect(() => {
    if (!draft.file) { setPreview(undefined); return; }
    const url = URL.createObjectURL(draft.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [draft.file]);

  const update = (next: Draft) => { setDraft(next); onDraft(next); };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || (!draft.body.trim() && !draft.file)) return;
    const key = draft.key ?? crypto.randomUUID();
    const parent = target.parent?.id;
    let body: unknown;
    if (draft.file) {
      const form = new FormData();
      form.set('body', draft.body);
      if (parent) form.set('reply_to_id', parent);
      form.set('image', draft.file);
      body = form;
    } else {
      body = source === 'art' ? { body: draft.body, reply_to: parent } : { body: draft.body, reply_to_id: parent };
    }
    submitting.current = true;
    setBusy(true);
    onBusy(true);
    update({ ...draft, key });
    try {
      const saved = await api<{ id: string }>(url, { method: 'POST', body, clientId: key });
      onSaved(saved.id);
      feedback(t('commentSent'));
    } catch {
      feedback(t('commentFailed'), 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return <form className="motion-screen my-2 flex min-w-0 flex-col gap-2 rounded-xl border border-line p-2" onSubmit={submit}>
    <BackButton onClick={() => { if (!submitting.current) onClose(); }} />
    {target.parent ? <p className="truncate px-1 text-caption font-semibold text-accent">
      {t('commentReplyingTo').replace('{name}', () => target.parent!.author.name)}
    </p> : null}
    <textarea rows={2} autoFocus disabled={busy} maxLength={source === 'art' ? 1000 : 2000}
      aria-label={t('commentPlaceholder')} placeholder={t('commentPlaceholder')} value={draft.body}
      className="w-full resize-y rounded-xl bg-neutral-soft/60 p-3 text-body-lg text-ink focus-visible:outline-2 focus-visible:outline-accent"
      onChange={event => update({ body: event.target.value, file: draft.file })} />
    {preview ? <div className="relative overflow-hidden rounded-xl">
      <img src={preview} alt={t('postPhoto')} className="max-h-40 w-full object-contain" />
      <button type="button" disabled={busy} aria-label={t('delete')} onClick={() => update({ body: draft.body, file: null })}
        className="absolute end-0 top-0 grid size-11 place-items-center rounded-full bg-black/65 text-white"><Icon name="close" size={20} /></button>
    </div> : null}
    <div className="flex flex-wrap items-center justify-between gap-1">
      <label className="flex min-h-11 cursor-pointer items-center gap-1 rounded-xl px-1 text-body-secondary text-accent focus-within:outline-2">
        <Icon name="add_photo_alternate" size={20} />{t('commentAttach')}
        <input type="file" className="sr-only" disabled={busy}
          accept={source === 'art' ? 'image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp,image/gif'}
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) update({ body: draft.body, file });
            event.target.value = '';
          }} />
      </label>
      <div className="ml-auto flex gap-1">
        <SecondaryButton onClick={onClose} disabled={busy}>{t('cancel')}</SecondaryButton>
        <PrimaryButton type="submit" disabled={busy || (!draft.body.trim() && !draft.file)} progress={busy}>{t('send')}</PrimaryButton>
      </div>
    </div>
  </form>;
}
