import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CATEGORIES, useCreateTask, type Category } from '../api';
import { apiUpload } from '@/shared/api/client';
import { CATEGORY_LABEL, docgenFits } from '../labels';
import { DocgenOffer } from '../DocgenPromo';
import { useT } from '@/shared/i18n';
import { AppHeader, Banner, Card, FieldError, Icon, PrimaryButton, Screen, SecondaryButton, Segmented } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';

/**
 * Post a task.
 *
 * The form is one screen: title, category, description, deadline, budget and up
 * to three files. A Docgen hint appears only where Docgen can actually produce
 * the work, and publishing in SruWork stays available next to it.
 */
export function WorkCreatePage() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const create = useCreateTask();

  const [kind, setKind] = useState<'help' | 'offer'>('help');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>('drawing');
  const [body, setBody] = useState('');
  const [deadline, setDeadline] = useState('');
  const [budget, setBudget] = useState('');
  const [negotiable, setNegotiable] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);

  const pickFiles = (list: FileList | null) => {
    if (!list) return;
    const next = [...files, ...Array.from(list)].slice(0, 3);
    setFiles(next);
  };

  const submit = async () => {
    setError('');
    if (title.trim().length < 3) {
      setError(t('workTitleTooShort'));
      return;
    }
    if (body.trim().length < 10) {
      setError(t('workBodyTooShort'));
      return;
    }
    try {
      const task = await create.mutateAsync({
        title: title.trim(),
        category,
        kind,
        body: body.trim(),
        deadline: deadline || undefined,
        budget_minor: negotiable || !budget ? undefined : String(Math.round(Number(budget) * 100)),
      });
      // Files go after the task exists: the server attaches them to a task id.
      if (files.length > 0) {
        setUploading(true);
        for (const file of files) {
          await apiUpload(
            `/work/tasks/${task.id}/files?kind=brief&name=${encodeURIComponent(file.name)}`,
            file,
            file.type || 'application/octet-stream',
          );
        }
        setUploading(false);
      }
      feedback(t('workCreated'));
      navigate(`/apps/work/task/${task.id}`, { replace: true });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('saveFailed'));
    }
  };

  const fits = docgenFits(category, title, body);

  return (
    <Screen header={<AppHeader title={t('workCreate')} onBack={() => navigate('/apps/work')} leadingIcon="add_task" />} bottomSpace>
      <div className="flex flex-col gap-3 pt-2">
        <Card className="gap-2 p-3">
          <label className="text-caption text-ink-2" htmlFor="work-title">{t('workTitle')}</label>
          <input
            id="work-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder={t('workTitlePlaceholder')}
            className="min-h-11 w-full rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none placeholder:text-ink-2"
          />

          <label className="pt-1 text-caption text-ink-2">{t('workKind')}</label>
          <Segmented<'help' | 'offer'>
            value={kind}
            onChange={setKind}
            options={[
              { value: 'help', label: t('workSectionHelp') },
              { value: 'offer', label: t('workSectionOffer') },
            ]}
          />

          <label className="pt-1 text-caption text-ink-2" htmlFor="work-category">{t('workCategory')}</label>
          <select
            id="work-category"
            value={category}
            onChange={(event) => setCategory(event.target.value as Category)}
            className="min-h-11 w-full rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none"
          >
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>{t(CATEGORY_LABEL[value])}</option>
            ))}
          </select>

          <label className="pt-1 text-caption text-ink-2" htmlFor="work-body">{t('workBody')}</label>
          <textarea
            id="work-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={4000}
            rows={5}
            placeholder={t('workBodyPlaceholder')}
            className="w-full rounded-xl bg-neutral-soft/60 px-3 py-2 text-body text-ink outline-none placeholder:text-ink-2"
          />

          <label className="pt-1 text-caption text-ink-2" htmlFor="work-deadline">{t('workDeadline')}</label>
          <input
            id="work-deadline"
            type="date"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
            className="min-h-11 w-full rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none"
          />

          <div className="flex items-center justify-between pt-1">
            <label className="text-caption text-ink-2" htmlFor="work-budget">{t('workBudget')}</label>
            <button
              type="button"
              onClick={() => setNegotiable((value) => !value)}
              className={`h-8 rounded-full px-3 text-caption font-semibold ${
                negotiable ? 'bg-accent-soft text-accent' : 'bg-neutral-soft text-ink-2'
              }`}
            >
              {t('workNegotiable')}
            </button>
          </div>
          <input
            id="work-budget"
            type="number"
            inputMode="numeric"
            min={0}
            disabled={negotiable}
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
            placeholder={negotiable ? t('workNegotiable') : '15000'}
            className="min-h-11 w-full rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none placeholder:text-ink-2 disabled:opacity-50"
          />

          <label className="pt-1 text-caption text-ink-2">{t('workFiles')}</label>
          {/* A visible drop zone instead of a bare file input: the browser default
              reads as a line of grey text, so nobody knows a file can be attached. */}
          <label
            htmlFor="work-files"
            className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-accent/50 bg-accent-soft/40 px-3 py-4 text-center"
          >
            <Icon name="upload_file" size={26} className="text-accent" />
            <span className="text-body-secondary-strong text-accent">{t('workFilesPick')}</span>
            <span className="text-caption text-ink-2">{t('workFilesHint')}</span>
            <input
              id="work-files"
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.zip,.dwg,.dxf"
              onChange={(event) => pickFiles(event.target.files)}
              className="sr-only"
            />
          </label>
          {files.length > 0 ? (
            <div className="flex flex-col gap-1">
              {files.map((file, index) => (
                <div key={`${file.name}-${index}`} className="flex items-center gap-2 text-caption text-ink-2">
                  <Icon name="attach_file" size={16} />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <button type="button" onClick={() => setFiles(files.filter((_, slot) => slot !== index))} className="text-danger">
                    <Icon name="close" size={16} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </Card>

        {fits && kind === 'help' ? <DocgenOffer product="other" topic={title || t('workDocgenTopicFallback')} /> : null}

        {error ? <FieldError>{error}</FieldError> : null}
        <Banner tone="info" icon="info" title={t('workTelegramHint')} />

        <PrimaryButton full onClick={() => void submit()} progress={create.isPending || uploading}>
          {t('workPublish')}
        </PrimaryButton>
        <SecondaryButton full onClick={() => navigate('/apps/work')}>{t('cancel')}</SecondaryButton>
      </div>
    </Screen>
  );
}

