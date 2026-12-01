import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/shared/api/client';
import type { Lang } from '@/shared/i18n';
import { PrimaryButton } from '@/shared/ui';
import { checkZenDeepSeek } from './api';
import type { ZenCopy } from './copy';

export function DeepSeekCheck({ language, copy }: { language: Lang; copy: ZenCopy }) {
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof checkZenDeepSeek>>>();
  const labels = copy.deepSeekCheck;

  useEffect(() => () => active.current?.abort(), []);

  const run = async () => {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setPending(true);
    setFailure('');
    setResult(undefined);
    try {
      const response = await checkZenDeepSeek(language, request.signal);
      if (!request.signal.aborted) setResult(response);
    } catch (error) {
      if (!request.signal.aborted) {
        const code = error instanceof ApiError ? error.code : '';
        setFailure(Object.hasOwn(labels.errors, code) ? labels.errors[code as keyof typeof labels.errors] : labels.errors.zen_deepseek_unavailable);
      }
    } finally {
      active.current = null;
      if (!request.signal.aborted) setPending(false);
    }
  };

  return <div className="flex flex-col gap-3">
    <p className="text-body-secondary text-ink-2">{labels.scenario}</p>
    <PrimaryButton full progress={pending} onClick={() => void run()}>{failure ? copy.retry : labels.title}</PrimaryButton>
    {pending ? <p role="status" className="text-caption text-ink-2">{labels.pending}</p> : null}
    {failure ? <p role="alert" className="rounded-xl bg-danger-soft p-3 text-body-secondary text-danger">{failure}</p> : null}
    {result ? <div role="status" className="rounded-xl border border-line bg-page p-3">
      <p className="text-body-secondary-strong text-ink">{labels.success}</p>
      <p className="mt-1 break-words text-caption text-ink-2">{result.model} · {labels.effort} {result.reasoning_effort}</p>
      <p className="mt-2 whitespace-pre-wrap text-body-secondary text-ink [overflow-wrap:anywhere]">{result.answer}</p>
    </div> : null}
  </div>;
}
