import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { Card, Chip, PrimaryButton, SecondaryButton, Skeleton } from '@/shared/ui';
import { zenAdminCopy } from './adminCopy';
import { checkZenDeepSeek, useZenProviderStatus } from './api';
import { zenCopy } from './copy';

export function DeepSeekCheck() {
  const { lang: language } = useI18n();
  const copy = zenCopy[language];
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof checkZenDeepSeek>>>();
  const labels = copy.deepSeekCheck;
  const admin = zenAdminCopy[language];
  const status = useZenProviderStatus();
  const provider = status.data;
  const ready = !status.isError && provider?.key_configured === true && provider.check_enabled === true;
  const outdatedFailure = (failure === 'zen_deepseek_key_missing' && provider?.key_configured) ||
    (failure === 'zen_deepseek_disabled' && provider?.check_enabled);
  const failureText = failure ? outdatedFailure
    ? admin.statusChanged
    : labels.errors[failure as keyof typeof labels.errors] : '';

  useEffect(() => () => active.current?.abort(), []);

  const run = async () => {
    if (active.current || !ready) return;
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
        setFailure(Object.hasOwn(labels.errors, code) ? code : 'zen_deepseek_unavailable');
        if (code === 'zen_deepseek_key_missing' || code === 'zen_deepseek_disabled') void status.refetch();
      }
    } finally {
      active.current = null;
      if (!request.signal.aborted) setPending(false);
    }
  };

  return <Card className="gap-3 p-4">
    <h2 className="text-body-strong text-ink">{admin.provider}</h2>
    {status.isPending ? <Skeleton className="h-20 rounded-xl" /> : null}
    {status.isError ? <div className="flex flex-wrap items-center justify-between gap-2" role="alert">
      <p className="text-body-secondary text-danger">{admin.loadStatus}</p>
      <SecondaryButton onClick={() => void status.refetch()} disabled={status.isFetching}>{copy.retry}</SecondaryButton>
    </div> : null}
    {provider ? <dl className="flex flex-col gap-2 rounded-xl border border-line p-3 text-body-secondary">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <dt className="text-ink-2">{admin.key}</dt>
        <dd><Chip tone={provider.key_configured ? 'success' : 'warning'}>{provider.key_configured ? admin.keyLoaded : admin.keyMissing}</Chip></dd>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <dt className="text-ink-2">{admin.check}</dt>
        <dd><Chip tone={provider.check_enabled ? 'success' : 'neutral'}>{provider.check_enabled ? admin.checkEnabled : admin.checkDisabled}</Chip></dd>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <dt className="text-ink-2">{admin.model}</dt>
        <dd className="break-words text-ink">{provider.model}</dd>
      </div>
    </dl> : null}
    {provider && !status.isError ? <div className="flex justify-end">
      <SecondaryButton onClick={() => void status.refetch()} disabled={pending || status.isFetching}>{admin.refreshStatus}</SecondaryButton>
    </div> : null}
    <p className="text-body-secondary text-ink-2">{labels.scenario}</p>
    <PrimaryButton full progress={pending} disabled={!ready || status.isFetching} onClick={() => void run()}>{failureText ? copy.retry : labels.title}</PrimaryButton>
    {pending ? <p role="status" className="text-caption text-ink-2">{labels.pending}</p> : null}
    {failureText ? <p role="alert" className="rounded-xl bg-danger-soft p-3 text-body-secondary text-danger">{failureText}</p> : null}
    {result ? <div role="status" className="rounded-xl border border-line bg-page p-3">
      <p className="text-body-secondary-strong text-ink">{labels.success}</p>
      <p className="mt-1 break-words text-caption text-ink-2">{result.model} · {labels.effort} {result.reasoning_effort}</p>
      <p className="mt-2 whitespace-pre-wrap text-body-secondary text-ink [overflow-wrap:anywhere]">{result.answer}</p>
    </div> : null}
  </Card>;
}
