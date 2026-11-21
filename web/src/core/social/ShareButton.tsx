import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { BackButton } from '@/shared/telegram/hooks';
import { copyText, isMiniApp, openTelegramLink } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { feedKeys } from './api';
import { miniAppLaunchURL, sharedDestination } from './shareLinks';

type Props = { payload: string; withLabel?: boolean; className?: string; shares?: number };

export function ShareButton({ payload, withLabel = false, className, shares }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [recorded, setRecorded] = useState(0);
  const cache = useQueryClient();
  const { me } = useSession();
  const count = shares === undefined ? undefined : Math.max(shares, recorded);

  async function recordShare() {
    if (shares === undefined) return;
    const [source, , id] = payload.split('_');
    if (!id) return;
    const prefix = source === 'art' ? '/art' : '';
    try {
      const result = await api<{ shares: number }>(`${prefix}/posts/${id}/share`, { method: 'POST' });
      setRecorded(current => Math.max(current, result.shares));
      const keys = source === 'art'
        ? [['art', me?.id, `/posts/${id}`], ['art', me?.id, 'pages']]
        : [feedKeys.post(id), feedKeys.all, feedKeys.authorPostsAll];
      for (const queryKey of keys) void cache.invalidateQueries({ queryKey, refetchType: 'none' });
    } catch { /* The link action is already complete. */ }
  }

  return <>
    <button type="button" aria-haspopup="dialog" aria-label={count === undefined ? t('share') : `${t('share')} (${count})`}
      onClick={() => setOpen(true)}
      className={className ?? 'motion-tap relative z-10 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-1 text-body-secondary tabular-nums text-ink-2 focus-visible:ring-2 focus-visible:ring-accent'}>
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-neutral-soft text-ink" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 7.5V3.8L22 12l-9 8.2V16c-4.6 0-8.4 1.5-11 4.2C3.2 13.8 6.9 9.1 13 7.5Z" />
        </svg>
      </span>
      {withLabel ? t('share') : null}{count === undefined ? null : <span aria-hidden="true">{count}</span>}
    </button>
    {open ? <ShareDialog key={payload} payload={payload} close={() => setOpen(false)} onShare={() => void recordShare()} /> : null}
  </>;
}

function ShareDialog({ payload, close, onShare }: { payload: string; close: () => void; onShare: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const completed = useRef(false);
  function finish() {
    if (completed.current) return;
    completed.current = true;
    onShare();
    close();
  }
  const t = useT();
  const feedback = useFeedback();
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ['share-link', payload],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const path = sharedDestination(payload);
      if (!path) throw new Error('Invalid share target');
      const art = /^art_(post|gallery)_([0-9]+)$/.exec(payload);
      if (art) {
        const result = await api<{ url: string; text: string }>(`/art/share/${art[1]}/${art[2]}`, { method: 'POST', signal });
        const link = new URL(result.url, window.location.origin);
        if (link.origin === window.location.origin || link.origin === 'https://t.me') return { url: link.href, text: result.text };
        throw new Error('Invalid share URL');
      }
      const config = await cache.fetchQuery({
        queryKey: ['public-config'],
        queryFn: () => api<{ bot_url: string; mini_app_url?: string }>('/config'),
        staleTime: 300_000,
      });
      return {
        url: miniAppLaunchURL(config.mini_app_url || config.bot_url, payload) || new URL(path, window.location.origin).href,
        text: payload.startsWith('art_') ? 'SruArt' : 'SruNal',
      };
    },
  });
  useEffect(() => {
    const node = dialog.current!;
    const active = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (active instanceof HTMLElement && active.isConnected) active.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={dialog} aria-label={t('share')} className="report-sheet motion-dialog" data-no-pull-refresh
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <BackButton onClick={close} />
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-headline-md text-ink">{t('share')}</h2>
        <button type="button" onClick={close} aria-label={t('close')} className="flex size-11 items-center justify-center text-ink-2"><Icon name="close" /></button>
      </div>
      {query.isPending && <p role="status" className="text-ink-2">{t('artLoading')}</p>}
      {query.isError && <button type="button" className="min-h-11 text-accent" onClick={() => void query.refetch()}>{t('retry')}</button>}
      {query.data && <div className="grid gap-2">
        <a className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-3 text-btn-text" target="_blank" rel="noopener noreferrer"
          href={`https://t.me/share/url?${new URLSearchParams(query.data)}`} onClick={event => {
            if (isMiniApp()) {
              try {
                openTelegramLink(event.currentTarget.href);
                event.preventDefault();
              } catch { /* Leave the fallback link active. */ }
            }
            finish();
          }}><Icon name="send" size={18} />{t('artSendTelegram')}</a>
        <button type="button" className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-neutral-soft px-3 text-ink"
          onClick={() => void copyText(query.data!.url).then(() => { feedback(t('splitLinkCopied')); finish(); }, () => feedback(t('saveFailed'), 'error'))}>
          {t('artCopyShare')}
        </button>
      </div>}
    </div>
  </dialog>, document.body);
}
