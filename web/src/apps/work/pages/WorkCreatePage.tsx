import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CATEGORIES, useCreateTask, type Category, type WorkPortfolio } from '../api';
import { ApiError, apiUpload } from '@/shared/api/client';
import { CATEGORY_LABEL, docgenFits } from '../labels';
import { DocgenOffer } from '../DocgenPromo';
import { useI18n } from '@/shared/i18n';
import { AppHeader, Banner, Card, FieldError, Icon, PrimaryButton, Screen, SecondaryButton, Segmented } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useSession } from '@/app/session';
import { deviceStorage } from '@/shared/telegram/sdk';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';
import { clearResume, saveResume } from '@/core/today/resume';
import { validShareId } from '@/core/social/shareLinks';
import { PortfolioField, portfolioLabels } from '../PortfolioField';

type WorkDraft = {
  requestKey?: string;
  kind: 'help' | 'offer'; title: string; category: Category; body: string;
  deadline: string; budget: string; negotiable: boolean;
  portfolio?: WorkPortfolio;
};
const initialDraft: WorkDraft = {
  kind: 'help', title: '', category: 'drawing', body: '', deadline: '', budget: '', negotiable: true,
};
const draftLifetime = 7 * 24 * 60 * 60 * 1000;

function readDraft(key: string): WorkDraft {
  try {
    const value = JSON.parse(deviceStorage.get(key) ?? 'null');
    if (typeof value?.at === 'number' && value.at <= Date.now() && Date.now() - value.at < draftLifetime) {
      return {
        requestKey: typeof value.requestKey === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.requestKey)
          ? value.requestKey : undefined,
        kind: value.kind === 'offer' ? 'offer' : 'help',
        category: CATEGORIES.includes(value.category) ? value.category : 'drawing',
        title: typeof value.title === 'string' ? value.title.slice(0, 120) : '',
        body: typeof value.body === 'string' ? value.body.slice(0, 4000) : '',
        deadline: typeof value.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.deadline) ? value.deadline : '',
        budget: typeof value.budget === 'string' ? value.budget.slice(0, 32) : '',
        negotiable: value.negotiable !== false,
        portfolio: value.portfolio?.kind === 'gallery' ? { kind: 'gallery' }
          : value.portfolio?.kind === 'post' && typeof value.portfolio.post_id === 'string' && validShareId(value.portfolio.post_id)
            ? { kind: 'post', post_id: value.portfolio.post_id } : undefined,
      };
    }
  } catch { /* Ignore an invalid local draft. */ }
  return initialDraft;
}

/**
 * Post a task.
 *
 * The form is one screen: title, category, description, deadline, budget and up
 * to three files. A Docgen hint appears only where Docgen can actually produce
 * the work, and publishing in SruWork stays available next to it.
 */
export function WorkCreatePage() {
  const { me } = useSession();
  return <WorkComposer key={me?.id} userId={me?.id} />;
}

function WorkComposer({ userId }: { userId?: string }) {
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const { state } = useLocation();
  const feedback = useFeedback();
  const create = useCreateTask();
  const draftKey = userId ? `srunal.work.draft.${userId}` : '';
  useDeviceKeys(draftKey);
  const [draft, setDraft] = useState(() => {
    const saved = readDraft(draftKey);
    return state?.fromToday && (state?.workKind === 'help' || state?.workKind === 'offer') ? { ...saved, kind: state.workKind } : saved;
  });
  const { kind, title, category, body, deadline, budget, negotiable } = draft;
  const [files, setFiles] = useState<{ file: File; key: string }[]>([]);
  const [publishedId, setPublishedId] = useState('');
  const [attached, setAttached] = useState(0);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const leave = () => navigate(state?.fromToday ? '/today' : '/apps/work');

  const updateDraft = (patch: Partial<WorkDraft>) => {
    const next = { ...draft, ...patch, requestKey: undefined };
    setDraft(next);
    if (!userId) return;
    if (Object.keys(next).some(key => next[key as keyof WorkDraft] !== initialDraft[key as keyof WorkDraft])) {
      deviceStorage.set(draftKey, JSON.stringify({ ...next, at: Date.now() }));
      saveResume(userId, { kind: 'work' });
    } else {
      deviceStorage.remove(draftKey);
      clearResume(userId, { kind: 'work' });
    }
  };

  const pickFiles = (list: FileList | null) => {
    if (!list) return;
    const next = [...files, ...Array.from(list, file => ({ file, key: crypto.randomUUID() }))].slice(0, 3);
    setFiles(next);
  };

  const submit = async () => {
    if (request.current || !userId) return;
    setError('');
    if (title.trim().length < 3) {
      setError(t('workTitleTooShort'));
      return;
    }
    if (body.trim().length < 10) {
      setError(t('workBodyTooShort'));
      return;
    }
    if (files.some(item => !item.file.size) || files.reduce((sum, item) => sum + item.file.size, 0) > 20 * 1024 * 1024) {
      setError(t('workFilesHint'));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    try {
      let taskId = publishedId;
      if (!taskId) {
        const clientId = draft.requestKey ?? crypto.randomUUID();
        const attempt = { ...draft, requestKey: clientId };
        setDraft(attempt);
        const snapshot = JSON.stringify({ ...attempt, at: Date.now() });
        deviceStorage.set(draftKey, snapshot);
        const task = await create.mutateAsync({
          clientId, signal: controller.signal, title: title.trim(), category, kind, body: body.trim(),
          deadline: deadline || undefined,
          budget_minor: negotiable || !budget ? undefined : String(Math.round(Number(budget) * 100)),
          portfolio: kind === 'offer' ? draft.portfolio : undefined,
        });
        if (controller.signal.aborted) return;
        taskId = task.id;
        setPublishedId(taskId);
        if (deviceStorage.get(draftKey) === snapshot) {
          deviceStorage.remove(draftKey);
          clearResume(userId, { kind: 'work' });
        }
      }
      if (files.length) {
        setUploading(true);
        for (const [offset, { file, key }] of files.slice(attached).entries()) {
          await apiUpload(
            `/work/tasks/${taskId}/files?kind=brief&name=${encodeURIComponent(file.name)}`,
            file, file.type || 'application/octet-stream', undefined, controller.signal, key,
          );
          if (controller.signal.aborted) return;
          setAttached(attached + offset + 1);
        }
      }
      feedback(t('workCreated'));
      navigate(`/apps/work/task/${taskId}`, { replace: true });
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure instanceof ApiError && (failure.code === 'invalid_portfolio' || failure.code === 'rules_required' && kind === 'offer' && !!draft.portfolio)
        ? portfolioLabels[lang].unavailable : failure instanceof Error ? failure.message : t('saveFailed'));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setUploading(false);
    }
  };

  const fits = docgenFits(category, title, body);

  if (publishedId) {
    const openTask = () => navigate(`/apps/work/task/${publishedId}`, { replace: true });
    return <Screen header={<AppHeader title={t('workCreated')} onBack={openTask} leadingIcon="work" />}>
      <Card className="mt-3 gap-3 p-4">
        <h2 className="text-headline-md text-ink">{title}</h2>
        <ul aria-live="polite" className="grid gap-2">
          {files.map(({ file, key }, index) => <li key={key} className="flex items-start gap-2 text-body-secondary">
            <Icon name={index < attached ? 'check' : 'attach_file'} size={18} />
            <span className="min-w-0 flex-1 break-words">{file.name}</span>
            <span className="text-ink-2">{t(index < attached ? 'workFileAttached' : 'workFilePending')}</span>
          </li>)}
        </ul>
        {error && <><FieldError>{error}</FieldError>
          <PrimaryButton full onClick={() => void submit()}>{t('workRetryFiles')}</PrimaryButton></>}
        <SecondaryButton full onClick={openTask}>{t('workOpenTask')}</SecondaryButton>
      </Card>
    </Screen>;
  }

  return (
    <Screen header={<AppHeader title={t('workCreate')} onBack={leave} leadingIcon="add_task" />} bottomSpace>
      <div className="flex flex-col gap-3 pt-2">
        <fieldset disabled={create.isPending || uploading} className="min-w-0">
        <Card className="gap-2 p-3">
          <label className="text-caption text-ink-2" htmlFor="work-title">{t('workTitle')}</label>
          <input
            id="work-title"
            value={title}
            onChange={(event) => updateDraft({ title: event.target.value })}
            maxLength={120}
            placeholder={t('workTitlePlaceholder')}
            className="min-h-11 w-full rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none placeholder:text-ink-2"
          />

          <label className="pt-1 text-caption text-ink-2">{t('workKind')}</label>
          <Segmented<'help' | 'offer'>
            value={kind}
            onChange={kind => updateDraft({ kind, portfolio: kind === 'offer' ? draft.portfolio : undefined })}
            options={[
              { value: 'help', label: t('workSectionHelp') },
              { value: 'offer', label: t('workSectionOffer') },
            ]}
          />

          <label className="pt-1 text-caption text-ink-2" htmlFor="work-category">{t('workCategory')}</label>
          <select
            id="work-category"
            value={category}
            onChange={(event) => updateDraft({ category: event.target.value as Category })}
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
            onChange={(event) => updateDraft({ body: event.target.value })}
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
            onChange={(event) => updateDraft({ deadline: event.target.value })}
            className="min-h-11 w-full rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none"
          />

          <div className="flex items-center justify-between pt-1">
            <label className="text-caption text-ink-2" htmlFor="work-budget">{t('workBudget')}</label>
            <button
              type="button"
              onClick={() => updateDraft({ negotiable: !negotiable })}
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
            onChange={(event) => updateDraft({ budget: event.target.value })}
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
              {files.map(({ file, key }, index) => (
                <div key={key} className="flex items-center gap-2 text-caption text-ink-2">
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
        {kind === 'offer' && <div className="mt-3">
          <PortfolioField value={draft.portfolio} onChange={portfolio => { setError(''); updateDraft({ portfolio }); }} />
        </div>}
        </fieldset>

        {fits && kind === 'help' ? <DocgenOffer product="other" topic={title || t('workDocgenTopicFallback')} /> : null}

        {error ? <FieldError>{error}</FieldError> : null}
        <Banner tone="info" icon="info" title={t('workTelegramHint')} />

        <PrimaryButton full onClick={() => void submit()} progress={create.isPending || uploading}>
          {t('workPublish')}
        </PrimaryButton>
        <SecondaryButton full onClick={leave}>{t('cancel')}</SecondaryButton>
      </div>
    </Screen>
  );
}

