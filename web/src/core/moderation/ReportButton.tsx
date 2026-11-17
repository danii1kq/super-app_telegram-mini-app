import { useState } from 'react';
import { useSubmitReport } from './api';
import { Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';

/**
 * A report action that opens a small inline form for the reason.
 *
 * The complaint goes to POST /reports and lands in the moderator queue. Nothing
 * here decides what happens next: the server owns the state and the role check.
 */
export function ReportButton({ kind, targetId, compact = false }: {
  kind: 'post' | 'user';
  targetId: string;
  compact?: boolean;
}) {
  const t = useT();
  const feedback = useFeedback();
  const submit = useSubmitReport();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');

  const send = () => {
    const text = reason.trim();
    if (text.length < 3) return;
    submit.mutate(
      { target_kind: kind, target_id: targetId, reason: text },
      {
        onSuccess: () => { setOpen(false); setReason(''); feedback(t('reportSent')); },
        onError: () => feedback(t('reportFailed'), 'error'),
      },
    );
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={compact
          ? 'relative z-10 flex min-h-11 min-w-11 items-center justify-center rounded-xl px-2 text-ink-2'
          : 'flex min-h-11 items-center gap-1.5 rounded-xl bg-neutral-soft px-3 text-caption text-ink-2'}
        aria-label={kind === 'post' ? t('reportPost') : t('reportUser')}
      >
        <Icon name="flag" size={compact ? 20 : 18} />
        {compact ? null : t(kind === 'post' ? 'reportPost' : 'reportUser')}
      </button>
    );
  }

  return (
    <div className="relative z-20 flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-[0_2px_12px_rgba(0,0,0,0.12)]">
      <span className="text-body-strong text-ink">{t(kind === 'post' ? 'reportPost' : 'reportUser')}</span>
      <span className="text-caption text-ink-2">{t('reportReasonHint')}</span>
      <textarea
        value={reason}
        onChange={(event) => setReason(event.target.value.slice(0, 1000))}
        placeholder={t('reportReason')}
        rows={3}
        maxLength={1000}
        autoFocus
        className="w-full resize-none rounded-lg bg-neutral-soft/60 px-3 py-2 text-body-lg text-ink outline-none placeholder:text-hint"
      />
      <div className="flex items-center justify-end gap-2">
        <button type="button" onClick={() => { setOpen(false); setReason(''); }} className="min-h-11 px-3 text-body-secondary text-ink-2">{t('reportCancel')}</button>
        <button
          type="button"
          disabled={reason.trim().length < 3 || submit.isPending}
          onClick={send}
          className="min-h-11 rounded-xl bg-accent px-4 text-body-secondary-strong text-btn-text disabled:opacity-50"
        >
          {t('reportSubmit')}
        </button>
      </div>
    </div>
  );
}
