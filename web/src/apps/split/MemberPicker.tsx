import { useEffect, useMemo, useState } from 'react';
import { useFriends } from '@/core/social/friends';
import { usePeople } from '@/core/social/api';
import { Avatar, Icon, SecondaryButton, Skeleton } from '@/shared/ui';
import { useT } from '@/shared/i18n';

/**
 * Member picker for a SruSplit group.
 *
 * Friends come first and are the default: that is the list a person actually
 * picks from. The general directory is a second tab and only searches after two
 * characters, so the whole users table is never shipped to the client.
 *
 * Selection lives in the parent, so switching tabs or typing a new query never
 * loses who was already picked.
 */
export function MemberPicker({
  selected,
  onToggle,
}: {
  selected: string[];
  onToggle: (id: string) => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<'friends' | 'search'>('friends');
  const [raw, setRaw] = useState('');
  const [query, setQuery] = useState('');
  // Names of the picked people, so a chip still reads well after the list
  // changes under it.
  const [names, setNames] = useState<Record<string, string>>({});

  // Debounce: a search fires 300 ms after typing stops, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(raw.trim()), 300);
    return () => clearTimeout(timer);
  }, [raw]);

  const friends = useFriends('', tab === 'friends');
  const directory = usePeople(tab === 'search' && query.length >= 2, query);

  const rows = useMemo(() => {
    if (tab === 'friends') return friends.data ?? [];
    return directory.data ?? [];
  }, [tab, friends.data, directory.data]);

  useEffect(() => {
    if (rows.length === 0) return;
    setNames((current) => {
      const next = { ...current };
      let changed = false;
      for (const person of rows) {
        if (next[person.id] !== person.public_name) {
          next[person.id] = person.public_name;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [rows]);

  const loading = tab === 'friends' ? friends.isLoading : directory.isFetching;
  const empty = tab === 'friends'
    ? friends.data?.length === 0
    : query.length >= 2 && !directory.isFetching && (directory.data?.length ?? 0) === 0;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {(['friends', 'search'] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`h-9 rounded-full px-3 text-caption font-semibold ${
              tab === value ? 'bg-accent-soft text-accent' : 'bg-neutral-soft text-ink-2'
            }`}
          >
            {value === 'friends' ? t('splitPickerFriends') : t('splitPickerSearch')}
          </button>
        ))}
      </div>

      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onToggle(id)}
              className="flex h-8 items-center gap-1 rounded-full bg-accent-soft px-3 text-caption font-semibold text-accent"
            >
              {names[id] ?? id}
              <Icon name="close" size={16} />
            </button>
          ))}
        </div>
      ) : null}

      {tab === 'search' ? (
        <input
          value={raw}
          onChange={(event) => setRaw(event.target.value)}
          placeholder={t('splitPickerSearchPlaceholder')}
          className="min-h-11 w-full rounded-xl bg-surface px-3 text-body text-ink outline-none placeholder:text-ink-2"
        />
      ) : null}

      {tab === 'search' && query.length < 2 ? (
        <p className="text-caption text-ink-2">{t('splitPickerHint')}</p>
      ) : null}

      {loading ? <Skeleton className="h-14 w-full" /> : null}

      {empty ? (
        <p className="py-2 text-caption text-ink-2">
          {tab === 'friends' ? t('friendsEmptyHint') : t('peopleEmpty')}
        </p>
      ) : null}

      <div className="flex flex-col">
        {rows.map((person) => {
          const picked = selected.includes(person.id);
          return (
            <button
              key={person.id}
              type="button"
              onClick={() => onToggle(person.id)}
              className="flex min-h-12 items-center gap-3 border-b border-line/60 py-1.5 text-left last:border-b-0"
            >
              <Avatar name={person.public_name} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-body text-ink [overflow-wrap:anywhere]">{person.public_name}</span>
                {person.username ? <span className="block text-caption text-ink-2">@{person.username}</span> : null}
              </span>
              <Icon name={picked ? 'check_circle' : 'radio_button_unchecked'} size={22} className={picked ? 'text-accent' : 'text-outline-variant'} />
            </button>
          );
        })}
      </div>

      {tab === 'friends' && friends.hasNextPage ? (
        <SecondaryButton full onClick={() => void friends.fetchNextPage()} disabled={friends.isFetchingNextPage}>
          {t('loadMore')}
        </SecondaryButton>
      ) : null}
    </div>
  );
}
