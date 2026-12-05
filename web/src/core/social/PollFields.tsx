import { useT } from '@/shared/i18n';
import { Icon, SecondaryButton } from '@/shared/ui';
import { parseLocalInput } from '@/apps/day/calendar';
import type { PollInput } from './api';

export type PollDraft = Omit<PollInput, 'closes_at'> & { deadline: string };

export const emptyPoll = (): PollDraft => ({
  question: '', options: ['', ''], multiple: false, voter_visibility: 'anonymous', results_after_close: false, deadline: '',
});

export function pollPayload(draft: PollDraft): PollInput | undefined {
  const { deadline, ...input } = draft;
  const date = deadline ? parseLocalInput(deadline) : undefined;
  const question = input.question.trim();
  const options = input.options.map(value => value.trim());
  if (!question || options.some(value => !value) || new Set(options.map(value => value.toLowerCase())).size !== options.length ||
      deadline && (!date || date.getTime() <= Date.now())) return;
  return { ...input, question, options, closes_at: date?.toISOString() ?? null, results_after_close: Boolean(date && input.results_after_close) };
}

const field = 'min-h-11 w-full rounded-lg border border-line bg-surface px-3 focus-visible:outline-2 focus-visible:outline-accent';

export function PollFields({ draft, change, disabled }: { draft: PollDraft; change: (draft: PollDraft) => void; disabled: boolean }) {
  const t = useT();
  const set = (patch: Partial<PollDraft>) => change({ ...draft, ...patch });
  return <fieldset disabled={disabled} className="flex flex-col gap-3 rounded-xl border border-line p-3">
    <legend className="px-1 text-body-strong">{t('pollTitle')}</legend>
    <label className="flex flex-col gap-1">{t('pollQuestion')}<input className={field} value={draft.question} maxLength={300}
      onChange={event => set({ question: event.target.value })} /></label>
    {draft.options.map((option, index) => <div key={index} className="flex items-end gap-2">
      <label className="flex min-w-0 flex-1 flex-col gap-1">{t('pollOption')} {index + 1}
        <input className={field} value={option} maxLength={100}
          onChange={event => set({ options: draft.options.map((value, i) => i === index ? event.target.value : value) })} />
      </label>
      {draft.options.length > 2 && <button type="button" className="grid size-11 shrink-0 place-items-center text-danger"
        aria-label={`${t('delete')} ${t('pollOption')} ${index + 1}`}
        onClick={() => set({ options: draft.options.filter((_, i) => i !== index) })}><Icon name="close" /></button>}
    </div>)}
    {draft.options.length < 5 && <SecondaryButton onClick={() => set({ options: [...draft.options, ''] })}>{t('pollAddOption')}</SecondaryButton>}
    <label className="flex min-h-11 items-center gap-2">
      <input className="accent-accent" type="checkbox" checked={draft.multiple} onChange={event => set({ multiple: event.target.checked })} />
      {t('pollMultiple')}
    </label>
    <label className="flex flex-col gap-1">{t('pollPrivacy')}
      <select className={field} value={draft.voter_visibility}
        onChange={event => set({ voter_visibility: event.target.value as PollInput['voter_visibility'] })}>
        <option value="anonymous">{t('pollAnonymous')}</option>
        <option value="author">{t('pollNamedAuthor')}</option>
        <option value="readers">{t('pollNamedReaders')}</option>
      </select>
    </label>
    <label className="flex flex-col gap-1">{t('pollDeadline')}<input className={field} type="datetime-local" value={draft.deadline}
      onChange={event => set({ deadline: event.target.value })} /></label>
    {draft.deadline && <label className="flex min-h-11 items-center gap-2">
      <input className="accent-accent" type="checkbox" checked={draft.results_after_close}
        onChange={event => set({ results_after_close: event.target.checked })} />{t('pollResultsAtClose')}
    </label>}
    <p className="text-caption text-ink-2">{t(draft.deadline ? 'pollDatedHint' : 'pollUndatedHint')}</p>
  </fieldset>;
}
