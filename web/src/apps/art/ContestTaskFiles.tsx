import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, apiBlob, apiUpload } from '@/shared/api/client';
import { useI18n, useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { ErrorMessage } from './components';
import type { ContestFile } from './model';

const acceptedFiles = '.jpg,.jpeg,.png,.webp,.pdf,.docx,.txt,.psd,.zip';

export function ContestTaskFiles({ files, contestId, editable = false, onChange, onBusy }: {
  files: ContestFile[];
  contestId?: string;
  editable?: boolean;
  onChange?: (files: ContestFile[]) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const t = useT();
  const { lang } = useI18n();
  const cache = useQueryClient();
  const [error, setError] = useState('');

  function updated(next: ContestFile[]) {
    if (onChange) onChange(next);
    else return cache.invalidateQueries({ queryKey: ['art'] });
  }

  const upload = useMutation({
    mutationFn: (file: File) => apiUpload<ContestFile>(
      `/art/${contestId ? `contests/${contestId}/files` : 'contest-files'}?name=${encodeURIComponent(file.name)}`,
      file, file.type || 'application/octet-stream',
    ),
    onSuccess: file => updated([...files, file]),
    onSettled: () => onBusy?.(false),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/art/contest-files/${id}`, { method: 'DELETE' }),
    onSuccess: (_, id) => updated(files.filter(file => file.id !== id)),
    onSettled: () => onBusy?.(false),
  });
  const download = useMutation({
    mutationFn: async (file: ContestFile) => {
      const blob = await apiBlob(`/art/contest-files/${file.id}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    },
  });
  const busy = upload.isPending || remove.isPending;
  const size = new Intl.NumberFormat(lang, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 });

  return <section className="art-task-files" aria-label={t('artTaskFiles')}>
    <h2>{t('artTaskFiles')}</h2>
    {files.length > 0 && <ul>
      {files.map(file => <li key={file.id}>
        <button type="button" className="art-task-file" disabled={download.isPending}
          aria-label={`${t('artDownloadFile')} ${file.name}`} onClick={() => download.mutate(file)}>
          <Icon name={file.mime.startsWith('image/') ? 'image' : 'description'} />
          <span><strong>{file.name}</strong><small>{size.format(file.size / 1024)}</small></span>
          <Icon name="download" size={20} />
        </button>
        {editable && <button type="button" className="art-icon" disabled={busy}
          aria-label={`${t('artRemove')} ${file.name}`} onClick={() => {
            setError(''); onBusy?.(true); remove.mutate(file.id);
          }}><Icon name="close" size={20} /></button>}
      </li>)}
    </ul>}
    {editable && <>
      <p className="art-hint">{t('artTaskFilesHint')}</p>
      {files.length < 5 && <label className={`art-button art-task-upload${busy ? ' disabled' : ''}`} aria-disabled={busy}>
        <Icon name="add" size={20} /><span>{t(upload.isPending ? 'artLoading' : 'artAttachFile')}</span>
        <input className="sr-only" type="file" accept={acceptedFiles} disabled={busy} onChange={event => {
          const file = event.target.files?.[0]; event.target.value = '';
          if (!file) return;
          if (!file.size || file.size > 10 * 1024 * 1024) { setError(t('artFileSizeError')); return; }
          if (files.length >= 5 || files.reduce((total, item) => total + item.size, file.size) > 25 * 1024 * 1024) {
            setError(t('artFileLimitError')); return;
          }
          setError(''); onBusy?.(true); upload.mutate(file);
        }} />
      </label>}
    </>}
    {error && <p className="art-error" role="alert">{error}</p>}
    <ErrorMessage error={upload.error || remove.error || download.error} />
  </section>;
}
