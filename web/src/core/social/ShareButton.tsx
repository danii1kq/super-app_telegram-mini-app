import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { BackButton } from '@/shared/telegram/hooks';
import { copyText, isMiniApp, openTelegramLink } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { miniAppLaunchURL, sharedDestination } from './shareLinks';

type Props = { payload: string; withLabel?: boolean; className?: string };

export function ShareButton({ payload, withLabel = false, className }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" aria-label={t('share')} onClick={() => setOpen(true)}
      className={className ?? 'relative z-10 inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-neutral-soft focus-visible:ring-2 focus-visible:ring-accent'}>
      <Icon name="arrow_forward" size={18} />{withLabel ? t('share') : null}
    </button>
    {open ? <ShareDialog key={payload} payload={payload} close={() => setOpen(false)} /> : null}
  </>;
}

function ShareDialog({ payload, close }: { payload: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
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
            if (!isMiniApp()) return;
            try {
              openTelegramLink(event.currentTarget.href);
              event.preventDefault();
              close();
            } catch { /* Leave the fallback link active. */ }
          }}><Icon name="send" size={18} />{t('artSendTelegram')}</a>
        <button type="button" className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-neutral-soft px-3 text-ink"
          onClick={() => void copyText(query.data!.url).then(() => { feedback(t('splitLinkCopied')); close(); }, () => feedback(t('saveFailed'), 'error'))}>
          {t('artCopyShare')}
        </button>
      </div>}
    </div>
  </dialog>, document.body);
}
