import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMyTasks } from '../api';
import { TaskCard } from './WorkHomePage';
import { useT } from '@/shared/i18n';
import { AppHeader, EmptyState, Screen, Segmented, Skeleton } from '@/shared/ui';

/**
 * My tasks: what the viewer posted and what they were chosen to do. Two tabs,
 * because a person is on both sides of the board at different times.
 */
export function WorkMinePage() {
  const t = useT();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [role, setRole] = useState<'author' | 'doer'>('author');
  const tasks = useMyTasks(role);

  return (
    <Screen header={<AppHeader title={t('workMine')} onBack={() => navigate(state?.fromToday ? '/today' : '/apps/work')} leadingIcon="assignment" />} bottomSpace>
      <div className="pt-2">
        <Segmented<'author' | 'doer'>
          value={role}
          onChange={setRole}
          options={[
            { value: 'author', label: t('workAsAuthor') },
            { value: 'doer', label: t('workAsDoer') },
          ]}
        />
      </div>

      {tasks.isLoading ? <Skeleton className="mt-3 h-24 w-full" /> : null}
      {tasks.data?.length === 0 && !tasks.isLoading ? (
        <div className="pt-3">
          <EmptyState icon="assignment" title={t('workMineEmpty')} />
        </div>
      ) : null}

      <div className="flex flex-col gap-2 pt-3">
        {tasks.data?.map((task) => <TaskCard key={task.id} task={task} />)}
      </div>
    </Screen>
  );
}
