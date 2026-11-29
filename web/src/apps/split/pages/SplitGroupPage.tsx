import { useNavigate, useParams } from 'react-router-dom';
import { formatMinor, useSplitBalances, useSplitExpenses } from '../api';
import { ExpenseComposer } from '../ExpenseComposer';
import { useGroupPeople, useReceipts } from '../receipts';
import {
  AppHeader,
  Banner,
  Card,
  Chip,
  EmptyState,
  Hairline,
  Icon,
  Row,
  Screen,
  SecondaryButton,
  SectionLabel,
  Skeleton,
} from '@/shared/ui';
import { useSession } from '@/app/session';
import { useT, useI18n } from '@/shared/i18n';
import { formatDayMonth } from '@/shared/i18n/date';

/** One expense group: balances, expenses and the add form. */
export function SplitGroupPage() {
  const { groupId = '' } = useParams();
  const t = useT();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const { me, status } = useSession();
  const ready = status === 'ready';
  const expenses = useSplitExpenses(groupId, ready);
  const balances = useSplitBalances(groupId, ready);
  const receipts = useReceipts(groupId);
  const people = useGroupPeople(groupId, ready);

  const nameOf = (userId: string): string => {
    if (userId === me?.id) return t('you');
    const person = people.data?.find((candidate) => candidate.id === userId);
    return person?.public_name ?? `${t('member')} ${userId}`;
  };

  return (
    <Screen header={<AppHeader title={t('splitGroup')} onBack={() => navigate('/apps/split')} />}>
      <div className="flex gap-2 pt-2">
        <SecondaryButton onClick={() => navigate(`/apps/split/${groupId}/receipt`)} full>
          <Icon name="photo_camera" size={18} />
          {t('receiptAdd')}
        </SecondaryButton>
        <SecondaryButton onClick={() => navigate(`/apps/split/${groupId}/debts`)} full>
          <Icon name="handshake" size={18} />
          {t('debts')}
        </SecondaryButton>
      </div>

      <SecondaryButton onClick={()=>navigate(`/apps/split/${groupId}/settlements`)} full>{t('splitHowToSettle')}</SecondaryButton>
      <SectionLabel>{t('splitReceipts')}</SectionLabel>
      <Card>
        {receipts.isLoading ? <div className="p-4"><Skeleton className="h-10 w-full" /></div> : null}
        {receipts.isError ? <Banner tone="danger" icon="error" title={t('error')} action={<SecondaryButton onClick={() => void receipts.refetch()}>{t('refresh')}</SecondaryButton>}>{t('retryConnection')}</Banner> : null}
        {receipts.data?.length === 0 ? <div className="px-4 py-3 text-caption text-ink-2">{t('splitReceiptsEmpty')}</div> : null}
        {receipts.data?.map(receipt=><Row key={receipt.id} icon="receipt_long" title={`${t('receiptTitle')} ${receipt.id}`} subtitle={t(receipt.status==='saved'?'splitSaved':receipt.status==='review'?'splitReview':receipt.status==='collecting'?'splitCollecting':receipt.status==='cancelled'?'splitCancelled':'splitDraft')} value={`${formatMinor(receipt.total_minor)} ₸`} onClick={()=>navigate(`/apps/split/${groupId}/receipts/${receipt.id}`)}/>)}
      </Card>
      <SectionLabel>{t('balances')}</SectionLabel>
      <Card>
        {balances.isLoading ? (
          <div className="p-4">
            <Skeleton className="h-10 w-full" />
          </div>
        ) : null}

        {balances.data && balances.data.length === 0 ? (
          <div className="px-4 py-3 text-caption text-ink-2">{t('noMembers')}</div>
        ) : null}

        {balances.data?.map((balance, index) => {
          const value = Number(balance.balance_minor);
          const mine = balance.user_id === me?.id;
          return (
            <div key={balance.user_id}>
              {index > 0 ? <Hairline /> : null}
              <Row
                icon="person"
                iconTone={mine ? 'accent' : 'ink-2'}
                title={nameOf(balance.user_id)}
                subtitle={`${t('paid')} ${formatMinor(balance.paid_minor)} ₸ · ${t('share2')} ${formatMinor(balance.share_minor)} ₸`}
                trailing={
                  <Chip tone={value > 0 ? 'success' : value < 0 ? 'danger' : 'neutral'}>
                    {value > 0 ? '+' : ''}
                    {formatMinor(balance.balance_minor)} ₸
                  </Chip>
                }
              />
            </div>
          );
        })}
      </Card>

      <SectionLabel>{t('expenses')}</SectionLabel>
      <ExpenseComposer groupId={groupId} ready={ready} />

      <div className="pt-2">
        {expenses.isLoading ? <Skeleton className="h-16 w-full" /> : null}

        {expenses.isError ? (
          <Banner tone="danger" icon="error" title={t('error')}>
            {t('retryConnection')}
          </Banner>
        ) : null}

        {expenses.data && expenses.data.length === 0 ? (
          <EmptyState icon="receipt_long" title={t('expenseEmpty')} text={t('expenseEmptyText')} />
        ) : null}

        {expenses.data && expenses.data.length > 0 ? (
          <Card>
            {expenses.data.map((expense, index) => (
              <div key={expense.id}>
                {index > 0 ? <Hairline /> : null}
                <Row
                  icon="payments"
                  title={expense.description || t('expenses')}
                  subtitle={formatDayMonth(expense.spent_at, lang)}
                  value={`${formatMinor(expense.amount_minor)} ₸`}
                />
              </div>
            ))}
          </Card>
        ) : null}
      </div>

      <div className="px-1 pt-4 text-caption text-ink-2">{t('splitNote')}</div>
    </Screen>
  );
}
