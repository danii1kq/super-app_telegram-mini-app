import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { PrimaryButton, SecondaryButton, Skeleton } from '@/shared/ui';
import { updateZenMemory, useZenMemory, zenKeys, type ZenMemory, type ZenMemoryAction } from './api';
import type { ZenCopy } from './copy';

export function MemoryPanel({ account, copy, locked, onClear }: {
  account: string;
  copy: ZenCopy;
  locked: boolean;
  onClear: () => void;
}) {
  const cache = useQueryClient();
  const query = useZenMemory(account);
  const active = useRef<AbortController | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => active.current?.abort(), []);

  const change = async (action: ZenMemoryAction) => {
    if (active.current || locked) return;
    const controller = new AbortController();
    active.current = controller;
    setSaving(true);
    setFailed(false);
    try {
      const data = await updateZenMemory(action, controller.signal);
      await cache.cancelQueries({ queryKey: zenKeys.memory(account) });
      if (!controller.signal.aborted) cache.setQueryData(zenKeys.memory(account), data);
    } catch {
      if (!controller.signal.aborted) {
        setFailed(true);
        void query.refetch();
      }
    } finally {
      if (!controller.signal.aborted) setSaving(false);
      active.current = null;
    }
  };

  return <div className="flex flex-col gap-4">
    <p className="text-body-secondary text-ink-2">{copy.memoryIntro}</p>
    {query.isLoading ? <Skeleton className="h-28 rounded-xl" /> : null}
    {query.isError ? <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-caption text-danger">{copy.loadFailed}</p>
      <SecondaryButton onClick={() => void query.refetch()}>{copy.retry}</SecondaryButton>
    </div> : null}
    {query.data ? <>
      <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-line p-3">
        <div className="min-w-0 grow basis-48">
          <p className="text-body-secondary-strong text-ink">{query.data.enabled ? copy.memoryOn : copy.memoryOff}</p>
          <p className="mt-1 text-caption text-ink-2">{copy.memoryConsent}</p>
        </div>
        <SecondaryButton onClick={() => void change({ action: query.data.enabled ? 'disable' : 'enable' })} disabled={saving || locked}>
          {query.data.enabled ? copy.disableMemory : copy.enableMemory}
        </SecondaryButton>
      </div>
      {query.data.enabled ? <div className="flex flex-col gap-2">
        <h3 className="text-body-secondary-strong text-ink">{copy.memoryConfirmed}</h3>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-body-secondary text-ink-2">{query.data.summary || copy.memoryEmpty}</p>
        {query.data.draft ? <MemoryReview key={query.data.revision} memory={query.data} copy={copy} disabled={saving || locked} onChange={change} /> : null}
      </div> : null}
    </> : null}
    {failed ? <p role="alert" className="text-caption text-danger">{copy.memoryFailed}</p> : null}
    <button type="button" className="min-h-11 self-start rounded-xl px-3 text-left text-body-secondary-strong text-danger hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-danger disabled:opacity-50"
      disabled={saving || locked} onClick={onClear}>{copy.clear}</button>
  </div>;
}

function MemoryReview({ memory, copy, disabled, onChange }: {
  memory: ZenMemory;
  copy: ZenCopy;
  disabled: boolean;
  onChange: (action: ZenMemoryAction) => Promise<void>;
}) {
  const [value, setValue] = useState(memory.draft ?? '');
  const words = value.trim().split(/\s+/u).filter(Boolean).length;
  return <form className="mt-2 flex flex-col gap-2 rounded-xl border border-line bg-page p-3" onSubmit={event => {
    event.preventDefault();
    if (words > 0 && words <= 180) void onChange({ action: 'approve', revision: memory.revision, summary: value.trim() });
  }}>
    <label htmlFor="zen-memory-review" className="text-body-secondary-strong text-ink">{copy.memoryReview}</label>
    <p id="zen-memory-review-hint" className="text-caption text-ink-2">{copy.memoryReviewHint}</p>
    <textarea id="zen-memory-review" aria-describedby="zen-memory-review-hint" rows={5} maxLength={1500} value={value}
      onChange={event => setValue(event.target.value)} disabled={disabled}
      className="resize-y rounded-xl border border-line bg-surface px-3 py-2 text-base text-ink" />
    <div className="flex flex-wrap gap-2">
      <PrimaryButton type="submit" disabled={disabled || words === 0 || words > 180}>{copy.memoryApprove}</PrimaryButton>
      <SecondaryButton onClick={() => void onChange({ action: 'reject', revision: memory.revision })} disabled={disabled}>{copy.memoryReject}</SecondaryButton>
    </div>
  </form>;
}
