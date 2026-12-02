import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSubmitReport } from './api';
import { Icon, PrimaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT, type DictKey } from '@/shared/i18n';
import { BackButton } from '@/shared/telegram/hooks';
import { ApiError } from '@/shared/api/client';

const reasons = [
  ['spam', 'reportSpam'], ['harassment', 'reportHarassment'], ['scam', 'reportScam'],
  ['violence', 'reportViolence'], ['sexual', 'reportSexual'], ['privacy', 'reportPrivacy'], ['other', 'reportOther'],
] as const satisfies readonly (readonly [string, DictKey])[];

type ReportKind = 'post' | 'user' | 'art_post' | 'art_profile' | 'comment' | 'art_comment';
const reportTitle = (kind: ReportKind) => kind === 'comment' || kind === 'art_comment' ? 'reportComment'
  : kind === 'post' || kind === 'art_post' ? 'reportPost' : 'reportUser';

export function ReportButton({ kind, targetId, targetName, compact = false }: {
  kind: ReportKind; targetId: string; targetName?: string; compact?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={trigger} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
      className={compact ? 'relative z-10 flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-neutral-soft focus-visible:ring-2 focus-visible:ring-accent' : 'flex min-h-11 items-center gap-2 rounded-xl bg-neutral-soft px-3 text-caption text-ink-2 focus-visible:ring-2 focus-visible:ring-accent'}
      aria-label={t(reportTitle(kind))}>
      <Icon name="report" size={compact ? 20 : 18} />
      {compact ? null : t('reportAction')}
    </button>
    {open ? <ReportDialog kind={kind} targetId={targetId} targetName={targetName} returnFocus={trigger.current} onClose={() => setOpen(false)} /> : null}
  </>;
}

function ReportDialog({ kind, targetId, targetName, returnFocus, onClose }: {
  kind: ReportKind; targetId: string; targetName?: string; returnFocus: HTMLButtonElement | null; onClose: () => void;
}) {
  const t = useT();
  const feedback = useFeedback();
  const request = useSubmitReport();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const details = useRef<HTMLTextAreaElement>(null);
  const sending = useRef(false);
  const id = useId();
  const [category, setCategory] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const close = () => { if (!sending.current) onClose(); };
  useEffect(() => {
    const node = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    node.showModal();
    title.current?.focus();
    const viewport = window.visualViewport;
    const resize = () => {
      if (!viewport) return;
      node.style.maxHeight = `${Math.max(0, viewport.height - 16)}px`;
      node.style.bottom = `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`;
    };
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    return () => {
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
      node.close(); document.body.style.overflow = overflow;
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, []);
  const send = () => {
    if (sending.current) return;
    if (!category) { setError(t('reportChooseReason')); return; }
    if ((category === 'other' || reason.trim()) && reason.trim().length < 3) {
      setError(t('reportDetailsRequired')); details.current?.focus(); return;
    }
    sending.current = true;
    setError('');
    request.mutate({ target_kind: kind, target_id: targetId, category, reason: reason.trim() }, {
      onSuccess: () => { feedback(t('reportSent')); onClose(); },
      onError: cause => setError(cause instanceof ApiError && cause.retryAt !== undefined ? cause.message :
        t(cause instanceof ApiError && cause.code === 'report_rate_limited' ? 'reportRateLimited' : cause instanceof ApiError && cause.status === 404 ? 'reportUnavailable' : 'reportFailed')),
      onSettled: () => { sending.current = false; },
    });
  };
  return createPortal(<dialog ref={dialog} className="report-sheet motion-dialog" data-no-pull-refresh aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`}
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <BackButton onClick={close} />
    <div className="flex max-h-[inherit] flex-col">
      <header className="flex shrink-0 items-start gap-3 border-b border-line px-5 pb-4 pt-5">
        <div className="min-w-0 flex-1">
          <h2 ref={title} tabIndex={-1} id={`${id}-title`} className="text-headline-md text-ink outline-none">{t(reportTitle(kind))}</h2>
          {targetName ? <p className="truncate pt-1 text-body-secondary text-ink-2">{targetName}</p> : null}
          <p id={`${id}-hint`} className="pt-2 text-caption text-ink-2">{t('reportPrivacyHint')}</p>
        </div>
        <button type="button" onClick={close} disabled={request.isPending} aria-label={t('close')} className="-mr-2 -mt-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-2 focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"><Icon name="close" size={22} /></button>
      </header>
      <form id={`${id}-form`} onSubmit={event => { event.preventDefault(); send(); }} className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
        <fieldset disabled={request.isPending}>
          <legend className="pb-2 text-body-strong text-ink">{t('reportChooseReason')}</legend>
          <div className="overflow-hidden rounded-xl border border-line">
            {reasons.map(([value, label], index) => <label key={value} className={`flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 text-body-secondary text-ink ${category === value ? 'bg-accent-soft' : ''} ${index ? 'border-t border-line' : ''}`}>
              <input type="radio" name={`${id}-category`} value={value} checked={category === value} onChange={() => { setCategory(value); setError(''); }} className="size-4 shrink-0 accent-accent focus-visible:ring-2 focus-visible:ring-accent" />
              {t(label)}
            </label>)}
          </div>
          <label htmlFor={`${id}-details`} className="block pb-2 pt-4 text-body-secondary-strong text-ink">{t(category === 'other' ? 'reportDetailsLabel' : 'reportDetailsOptional')}</label>
          <textarea ref={details} id={`${id}-details`} name="reason" value={reason} rows={3} maxLength={1000}
            onChange={event => { setReason(event.target.value); setError(''); }} placeholder={t('reportDetailsPlaceholder')}
            aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
            className="w-full resize-none rounded-xl border border-line bg-neutral-soft/40 p-3 text-body-lg text-ink outline-none placeholder:text-hint focus-visible:ring-2 focus-visible:ring-accent" />
        </fieldset>
        {error ? <p id={`${id}-error`} role="alert" className="pt-2 text-caption text-danger">{error}</p> : null}
      </form>
      <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-line px-5 pt-3 pb-[max(1rem,var(--safe-bottom))]">
        <button type="button" onClick={close} disabled={request.isPending} className="min-h-12 rounded-xl px-3 text-body-secondary text-ink-2 focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40">{t('reportCancel')}</button>
        <PrimaryButton disabled={!category} progress={request.isPending} onClick={send}>{t('reportSubmit')}</PrimaryButton>
      </footer>
    </div>
  </dialog>, document.body);
}
