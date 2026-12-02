import { useEffect, useState } from 'react';
import { useSession } from '@/app/session';
import { useT, type DictKey } from '@/shared/i18n';
import { Banner, Card, Icon, PrimaryButton, SecondaryButton, SectionLabel, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { parseMinor } from './api';
import { deleteDeviceExpenseTemplate, readDeviceExpenseTemplates, saveDeviceExpenseTemplate } from './deviceExpenseTemplates';
import { useSplitLabels } from './labels';
import { newRequestId, useAddExpense } from './mutations';
import { useGroupMembers, useGroupPeople } from './receipts';
import { expenseTemplateStorageKey, reconcileTemplateMembers, type ExpenseCategory, type ExpenseTemplate } from './templates';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';

const categoryKeys: Record<ExpenseCategory, DictKey> = {
  groceries: 'catGroceries',
  cafe: 'catCafe',
  transport: 'catTransport',
  home: 'catHome',
  fun: 'catFun',
  other: 'catOther',
};
const categories = Object.keys(categoryKeys) as ExpenseCategory[];
const field = 'w-full rounded-lg bg-neutral-soft/60 px-3 py-2 text-body-lg text-ink outline-none placeholder:text-hint';

/** Manual equal-split expense plus this account's device-only typical expenses. */
export function ExpenseComposer({ groupId, ready }: { groupId: string; ready: boolean }) {
  const t = useT();
  const local = useSplitLabels();
  const feedback = useFeedback();
  const { me } = useSession();
  const addExpense = useAddExpense(groupId);
  const members = useGroupMembers(groupId, ready);
  const people = useGroupPeople(groupId, ready);
  const [composing, setComposing] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('other');
  const [participants, setParticipants] = useState<string[]>([]);
  const [templates, setTemplates] = useState<ExpenseTemplate[]>([]);
  const [applying, setApplying] = useState('');
  const [reviewRequired, setReviewRequired] = useState(false);
  const [participantsConfirmed, setParticipantsConfirmed] = useState(false);

  const accountId = me?.id;
  useDeviceKeys(accountId ? expenseTemplateStorageKey(accountId) : '');
  useEffect(() => {
    setTemplates(accountId ? readDeviceExpenseTemplates(accountId) : []);
    setReviewRequired(false);
    setParticipantsConfirmed(false);
  }, [accountId]);

  const nameOf = (userId: string): string => {
    if (userId === me?.id) return t('you');
    return people.data?.find(person => person.id === userId)?.public_name ?? `${t('member')} ${userId}`;
  };

  const toggleParticipant = (userId: string) => {
    setParticipants(current => current.includes(userId)
      ? current.filter(value => value !== userId)
      : [...current, userId]);
    // A confirmed stale list must be confirmed again after it is edited.
    setParticipantsConfirmed(false);
  };

  const applyTemplate = async (template: ExpenseTemplate) => {
    if (!me || applying) return;
    setApplying(template.id);
    try {
      // refetch() is intentional: cached/global people are not proof of current
      // ACTIVE membership. The server endpoint is the source for this check.
      const result = await members.refetch();
      if (result.error || !result.data) throw result.error ?? new Error('Group members unavailable');
      const reconciled = reconcileTemplateMembers(template.memberIds, result.data, me.id);
      setDescription(template.title);
      setCategory(template.category);
      setParticipants(reconciled.participants);
      setReviewRequired(reconciled.missing.length > 0);
      setParticipantsConfirmed(false);
      setComposing(true);
      // The persistent warning below carries the details; do not replace it with
      // a transient toast that could disappear before the participant review.
    } catch {
      feedback(local('templateApplyFailed'), 'error');
    } finally {
      setApplying('');
    }
  };

  const saveTemplate = () => {
    if (!me) return;
    if (reviewRequired && !participantsConfirmed) {
      feedback(local('participantsNeedReview'), 'error');
      return;
    }
    try {
      const memberIds = participants.length > 0 ? participants : [me.id];
      setTemplates(saveDeviceExpenseTemplate(me.id, { title: description, category, memberIds }));
      feedback(local('templateSaved'));
    } catch {
      feedback(local('templateSaveFailed'), 'error');
    }
  };

  const removeTemplate = (template: ExpenseTemplate) => {
    if (!me || !window.confirm(local('deleteTemplateConfirm'))) return;
    try {
      setTemplates(deleteDeviceExpenseTemplate(me.id, template.id));
      feedback(local('templateDeleted'));
    } catch {
      feedback(local('templateDeleteFailed'), 'error');
    }
  };

  const submit = () => {
    const minor = parseMinor(amount);
    if (!description.trim() || minor === null || !me) {
      feedback(t('checkAmount'), 'error');
      return;
    }
    if (reviewRequired && !participantsConfirmed) {
      feedback(local('participantsNeedReview'), 'error');
      return;
    }
    // The payer takes part by default: a share nobody carries would break the
    // zero-sum invariant the server checks. A stale template can reach this
    // fallback only after the explicit participant confirmation above.
    const chosen = participants.length > 0 ? participants : [me.id];
    addExpense.mutate({
      clientRequestId: newRequestId(),
      description: description.trim(),
      category,
      amountMinor: minor,
      payerId: me.id,
      participants: chosen.includes(me.id) ? chosen : [me.id, ...chosen],
    }, {
      onSuccess: () => {
        setDescription('');
        setAmount('');
        setCategory('other');
        setParticipants([]);
        setReviewRequired(false);
        setParticipantsConfirmed(false);
        setComposing(false);
        feedback(t('expenseAdded'));
      },
      onError: () => feedback(t('expenseFailed'), 'error'),
    });
  };

  return <>
    {templates.length > 0 && <>
      <SectionLabel>{local('expenseTemplates')}</SectionLabel>
      <Card>
        {templates.map(template => <div key={template.id} className="flex min-h-[52px] items-center gap-2 border-b border-line/60 px-3 py-2 last:border-b-0">
          <span className="flex size-9 shrink-0 items-center justify-center text-accent"><Icon name="bookmark" size={21} /></span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-body-strong text-ink">{template.title}</span>
            <span className="block text-caption text-ink-2">{t(categoryKeys[template.category])} · {template.memberIds.length} {local('templateMembers')}</span>
          </span>
          <button type="button" className="min-h-10 rounded-lg bg-accent-soft px-2 text-caption font-semibold text-accent disabled:opacity-50"
            disabled={Boolean(applying)} onClick={() => void applyTemplate(template)}>{local('applyTemplate')}</button>
          <button type="button" className="flex size-10 shrink-0 items-center justify-center rounded-lg text-danger"
            aria-label={`${local('deleteTemplate')}: ${template.title}`} title={local('deleteTemplate')}
            onClick={() => removeTemplate(template)}><Icon name="delete" size={20} /></button>
        </div>)}
      </Card>
    </>}

    {composing ? <Card className="mt-2 p-3">
      <input value={description} onChange={event => setDescription(event.target.value)}
        placeholder={t('expenseWhat')} maxLength={200} className={field} />
      <input value={amount} onChange={event => setAmount(event.target.value)}
        placeholder={t('expenseAmount')} inputMode="decimal" className={`${field} mt-2`} />
      <label className="mt-3 block text-caption text-ink-2">{t('category')}
        <select className={`${field} mt-1 min-h-11`} value={category}
          onChange={event => setCategory(event.target.value as ExpenseCategory)}>
          {categories.map(value => <option key={value} value={value}>{t(categoryKeys[value])}</option>)}
        </select>
      </label>

      <div className="pt-3 text-caption text-ink-2">{t('addMembers')}</div>
      {members.isLoading ? <Skeleton className="mt-2 h-10 w-full" /> : null}
      {members.isError ? <div className="pt-2"><Banner tone="danger" icon="error" title={t('error')}>{t('retryConnection')}</Banner></div> : null}
      <div className="flex flex-wrap gap-1.5 pt-1">
        {members.data?.map(userId => {
          const picked = participants.includes(userId);
          return <button key={userId} type="button" onClick={() => toggleParticipant(userId)}
            aria-pressed={picked}
            className={picked
              ? 'min-h-8 rounded-full bg-accent-soft px-3 text-caption font-semibold text-accent'
              : 'min-h-8 rounded-full bg-neutral-soft px-3 text-caption text-ink-2'}>
            {nameOf(userId)}
          </button>;
        })}
      </div>

      {reviewRequired && <div className="pt-3">
        <Banner tone="warning" icon="warning" title={local('participantsNeedReview')}>{local('templateMembersLeft')}</Banner>
        <label className="flex min-h-11 items-start gap-2 pt-3 text-caption text-ink">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={participantsConfirmed}
            onChange={event => setParticipantsConfirmed(event.target.checked)} />
          {local('confirmParticipants')}
        </label>
      </div>}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
        <button type="button" onClick={() => setComposing(false)} className="min-h-11 text-body-secondary text-ink-2">{t('cancel')}</button>
        <SecondaryButton disabled={!description.trim() || Boolean(applying) || (reviewRequired && !participantsConfirmed)} onClick={saveTemplate}>
          <Icon name="bookmark_add" size={18} />{local('saveTemplate')}
        </SecondaryButton>
        <PrimaryButton onClick={submit} progress={addExpense.isPending} disabled={Boolean(applying) || (reviewRequired && !participantsConfirmed)}>{t('save')}</PrimaryButton>
      </div>
    </Card> : <button type="button" onClick={() => setComposing(true)}
      className="mt-2 flex w-full items-center gap-2 rounded-[14px] bg-surface px-4 py-3 text-left text-body-lg text-hint">
      <Icon name="add_circle" size={20} className="text-accent" />{t('addExpense')}
    </button>}
  </>;
}
