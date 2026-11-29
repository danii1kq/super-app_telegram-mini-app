import { useState } from 'react';
import { useI18n } from '@/shared/i18n';
import { Banner, Card, Chip, EmptyState, PrimaryButton, Segmented, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { zenCopy } from './copy';
import { useAdminZenReports, useAdminZenReportStatus, type ZenReportStatus } from './reports';

export function AdminZenReports() {
  const { lang } = useI18n();
  const copy = zenCopy[lang];
  const feedback = useFeedback();
  const [status, setStatus] = useState<ZenReportStatus>('new');
  const reports = useAdminZenReports(status, true);
  const update = useAdminZenReportStatus();
  const labels = { new: copy.reportStatusNew, review: copy.reportStatusReview, closed: copy.reportStatusClosed };
  const categories = { dangerous_advice: copy.reportDangerous, incorrect_answer: copy.reportIncorrect, rude: copy.reportRude, technical_error: copy.reportTechnical };
  return <section className="flex flex-col gap-3" aria-label={copy.adminReports}>
    <Segmented value={status} onChange={value => setStatus(value as ZenReportStatus)} options={[
      { value: 'new', label: copy.reportStatusNew }, { value: 'review', label: copy.reportStatusReview }, { value: 'closed', label: copy.reportStatusClosed },
    ]} />
    {reports.isLoading ? <Skeleton className="h-28 rounded-xl" /> : null}
    {reports.isError ? <Banner tone="danger" icon="error" title={copy.reportFailed} /> : null}
    {reports.data?.length === 0 ? <EmptyState icon="report" title={copy.adminNoReports} /> : null}
    {reports.data?.map(report => <Card key={report.id} className="gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <strong className="text-body-strong text-ink">{categories[report.category]}</strong>
        <Chip tone={report.status === 'closed' ? 'success' : report.status === 'review' ? 'warning' : 'neutral'}>{labels[report.status]}</Chip>
      </div>
      <time dateTime={report.created_at} className="text-caption text-ink-2">{new Date(report.created_at).toLocaleString(lang)}</time>
      {report.technical ? <p className="text-caption text-ink-2">{report.technical.client ?? 'srunal-web'} · {report.technical.language ?? '-'}</p> : null}
      {report.excerpt ? <div className="flex flex-col gap-2 rounded-xl bg-neutral-soft/50 p-3">
        <blockquote className="whitespace-pre-wrap break-words text-body-secondary text-ink"><strong>{copy.you}:</strong> {report.excerpt.user_text}</blockquote>
        <blockquote className="whitespace-pre-wrap break-words text-body-secondary text-ink"><strong>{copy.assistant}:</strong> {report.excerpt.assistant_text}</blockquote>
      </div> : <p className="text-caption text-ink-2">{copy.adminNoExcerpt}</p>}
      {report.status !== 'closed' ? <div className="flex flex-wrap gap-2">
        {report.status === 'new' ? <PrimaryButton disabled={update.isPending} onClick={() => update.mutate({ id: report.id, status: 'review' }, { onError: () => feedback(copy.reportFailed, 'error') })}>{copy.reportStatusReview}</PrimaryButton> : null}
        <PrimaryButton disabled={update.isPending} onClick={() => update.mutate({ id: report.id, status: 'closed' }, { onError: () => feedback(copy.reportFailed, 'error') })}>{copy.reportStatusClosed}</PrimaryButton>
      </div> : null}
    </Card>)}
  </section>;
}
