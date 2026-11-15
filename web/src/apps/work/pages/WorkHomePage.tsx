import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CATEGORIES, useBoard, type Category, type Task } from '../api';
import { CATEGORY_LABEL, formatDeadline, formatTenge } from '../labels';
import { DocgenPromo } from '../DocgenPromo';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import {
  AppHeader, Banner, Card, EmptyState, Icon, PrimaryButton, Screen, SecondaryButton, Skeleton,
} from '@/shared/ui';

/**
 * SruWork home: the Docgen block, the open board, a category filter and the way
 * to post a task. The board is paged, never the whole table.
 */
export function WorkHomePage() {
  const t = useT();
  const navigate = useNavigate();
  const { status } = useSession();
  const [category, setCategory] = useState<Category | ''>('');
  const [raw, setRaw] = useState('');
  const [query, setQuery] = useState('');

  const ready = status === 'ready';
  const board = useBoard(category, query, ready);

  const search = (value: string) => {
    setRaw(value);
  };

  // A search fires 300 ms after typing stops, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(raw.trim()), 300);
    return () => clearTimeout(timer);
  }, [raw]);

  return (
    <Screen header={<AppHeader title="SruWork" onBack={() => navigate('/apps')} leadingIcon="work" />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')} /></div> : null}

      <div className="pt-2">
        <DocgenPromo />
      </div>

      <div className="flex gap-2 pt-3">
        <PrimaryButton full onClick={() => navigate('/apps/work/new')}>
          <Icon name="add" size={18} />
          {t('workCreate')}
        </PrimaryButton>
        <SecondaryButton full onClick={() => navigate('/apps/work/mine')}>
          <Icon name="assignment" size={18} />
          {t('workMine')}
        </SecondaryButton>
      </div>

      <div className="pt-3">
        <input
          value={raw}
          onChange={(event) => search(event.target.value)}
          placeholder={t('workSearch')}
          className="min-h-11 w-full rounded-xl bg-surface px-3 text-body text-ink outline-none placeholder:text-ink-2"
        />
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 pt-2">
        <button
          type="button"
          onClick={() => setCategory('')}
          className={`h-9 shrink-0 rounded-full px-3 text-caption font-semibold ${
            category === '' ? 'bg-accent-soft text-accent' : 'bg-neutral-soft text-ink-2'
          }`}
        >
          {t('workAllCategories')}
        </button>
        {CATEGORIES.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setCategory(value)}
            className={`h-9 shrink-0 rounded-full px-3 text-caption font-semibold ${
              category === value ? 'bg-accent-soft text-accent' : 'bg-neutral-soft text-ink-2'
            }`}
          >
            {t(CATEGORY_LABEL[value])}
          </button>
        ))}
      </div>

      {board.isLoading ? <Skeleton className="mt-3 h-24 w-full" /> : null}
      {board.isError ? (
        <div className="pt-3">
          <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void board.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} />
        </div>
      ) : null}
      {board.data?.length === 0 && !board.isLoading ? (
        <div className="pt-3">
          <EmptyState icon="work" title={t('workEmpty')} text={t('workEmptyHint')} />
        </div>
      ) : null}

      <div className="flex flex-col gap-2 pt-3">
        {board.data?.map((task) => <TaskCard key={task.id} task={task} />)}
      </div>

      {board.hasNextPage ? (
        <div className="pt-3">
          <PrimaryButton full onClick={() => void board.fetchNextPage()} disabled={board.isFetchingNextPage} progress={board.isFetchingNextPage}>
            {t('loadMore')}
          </PrimaryButton>
        </div>
      ) : null}

      <div className="px-1 pt-4 text-caption text-ink-2">{t('workNote')}</div>
    </Screen>
  );
}

/** One board card: what the task is, what it pays and when it is due. */
export function TaskCard({ task }: { task: Task }) {
  const t = useT();
  const navigate = useNavigate();
  const budget = formatTenge(task.budget_minor);
  const deadline = formatDeadline(task.deadline);

  return (
    <button
      type="button"
      onClick={() => navigate(`/apps/work/task/${task.id}`)}
      className="flex flex-col gap-1.5 rounded-[18px] bg-surface p-4 text-left transition active:scale-[0.99]"
    >
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 break-words text-body-strong text-ink [overflow-wrap:anywhere]">{task.title}</span>
        <span className="shrink-0 rounded-full bg-neutral-soft px-2 py-0.5 text-chip text-ink-2">{t(CATEGORY_LABEL[task.category])}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-2">
        <span className="flex items-center gap-1"><Icon name="person" size={15} />{task.author_name}</span>
        <span className="flex items-center gap-1"><Icon name="payments" size={15} />{budget || t('workNegotiable')}</span>
        {deadline ? <span className="flex items-center gap-1"><Icon name="event" size={15} />{deadline}</span> : null}
        <span className="flex items-center gap-1"><Icon name="forum" size={15} />{task.offers}</span>
        {task.files > 0 ? <span className="flex items-center gap-1"><Icon name="attach_file" size={15} />{task.files}</span> : null}
      </div>
    </button>
  );
}
