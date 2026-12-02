import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/shared/i18n';
import { ApiError } from '@/shared/api/client';
import { BackButton } from '@/shared/telegram/hooks';
import { Icon, PrimaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import type { ZenMessage } from './api';
import type { ZenCopy } from './copy';
import { useZenReport, type ZenReportCategory } from './reports';

export function ReportDialog({ pair, copy, onClose }: { pair: { user?: ZenMessage; assistant: ZenMessage }; copy: ZenCopy; onClose: () => void }) {
  const { lang } = useI18n();
  const feedback = useFeedback();
  const report = useZenReport();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const sending = useRef(false);
  const id = useId();
  const [category, setCategory] = useState<ZenReportCategory | ''>('');
  const [includePair, setIncludePair] = useState(false);
  const [clientId] = useState(crypto.randomUUID());
  const [error, setError] = useState(false);
  const close = () => { if (!sending.current) onClose(); };

  useEffect(() => {
    const node = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    node.showModal();
    title.current?.focus();
    return () => { node.close(); document.body.style.overflow = overflow; };
  }, []);

  const submit = async () => {
    if (!category || sending.current) return;
    sending.current = true;
    setError(false);
    try {
      await report.mutateAsync({ messageId: pair.assistant.id, userMessageId: includePair ? pair.user?.id : undefined, category, clientId, language: lang });
      feedback(copy.reportSent);
      onClose();
    } catch {
      setError(true);
    } finally {
      sending.current = false;
    }
  };

  const categories: { value: ZenReportCategory; label: string }[] = [
    { value: 'dangerous_advice', label: copy.reportDangerous }, { value: 'incorrect_answer', label: copy.reportIncorrect },
    { value: 'rude', label: copy.reportRude }, { value: 'technical_error', label: copy.reportTechnical },
  ];
  return createPortal(<dialog ref={dialog} className="report-sheet motion-dialog" data-no-pull-refresh aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <BackButton onClick={close} />
    <div className="flex max-h-[inherit] flex-col">
      <header className="flex shrink-0 items-start gap-3 border-b border-line px-5 pb-4 pt-5">
        <div className="min-w-0 flex-1">
          <h2 ref={title} tabIndex={-1} id={`${id}-title`} className="text-headline-md text-ink outline-none">{copy.reportTitle}</h2>
          <p className="pt-2 text-caption text-ink-2">{copy.reportHint}</p>
        </div>
        <button type="button" onClick={close} disabled={report.isPending} aria-label={copy.back} className="-mr-2 -mt-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-2"><Icon name="close" /></button>
      </header>
      <form className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <fieldset disabled={report.isPending}>
          <div className="overflow-hidden rounded-xl border border-line">
            {categories.map((item, index) => <label key={item.value} className={`flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 text-body-secondary text-ink ${category === item.value ? 'bg-accent-soft' : ''} ${index ? 'border-t border-line' : ''}`}>
              <input type="radio" name={`${id}-category`} value={item.value} checked={category === item.value} onChange={() => setCategory(item.value)} className="size-4 accent-accent" />
              {item.label}
            </label>)}
          </div>
          <p className="py-3 text-caption text-ink-2">{copy.reportDefault}</p>
          {pair.user ? <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-secondary-strong text-ink">
            <input type="checkbox" checked={includePair} onChange={event => setIncludePair(event.target.checked)} className="size-5 accent-accent" />{copy.reportAttach}
          </label> : null}
          {includePair && pair.user ? <section className="mt-3 flex flex-col gap-2 rounded-xl border border-line bg-neutral-soft/40 p-3" aria-label={copy.reportPreview}>
            <p className="text-caption text-ink-2">{copy.reportPreview}</p>
            <blockquote className="whitespace-pre-wrap break-words text-body-secondary text-ink"><strong>{copy.you}:</strong> {pair.user.text}</blockquote>
            <blockquote className="whitespace-pre-wrap break-words text-body-secondary text-ink"><strong>{copy.assistant}:</strong> {pair.assistant.text}</blockquote>
          </section> : null}
          {error ? <p role="alert" className="pt-3 text-caption text-danger">{report.error instanceof ApiError && report.error.retryAt !== undefined ? report.error.message : copy.reportFailed}</p> : null}
          <div className="flex justify-end gap-2 pt-4">
            <button type="button" onClick={close} className="min-h-11 rounded-xl px-3 text-body-secondary-strong text-ink-2">{copy.back}</button>
            <PrimaryButton type="submit" disabled={!category} progress={report.isPending}>{copy.reportSend}</PrimaryButton>
          </div>
        </fieldset>
      </form>
    </div>
  </dialog>, document.body);
}
