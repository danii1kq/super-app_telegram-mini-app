import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { useSession } from '@/app/session';
import { localDayKey } from '@/apps/day/calendar';
import { api, ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { BackButton } from '@/shared/telegram/hooks';
import { FieldError, Icon, PrimaryButton, SecondaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';

type Source = 'feed' | 'art';
export type PostReminder = { source: Source; post_id: string; due_at: string; bot: boolean };
const labels = {
  ru: { title: 'Напомнить', hour: 'Через час', tomorrow: 'Завтра', when: 'Выбрать время',
    bot: 'Прислать уведомление в Telegram', remove: 'Отменить напоминание', optIn: 'Включите уведомления Telegram в настройках.',
    invalidTime: 'Выберите время в будущем', saved: 'Напоминание сохранено', removed: 'Напоминание отменено' },
  kk: { title: 'Еске салу', hour: 'Бір сағаттан кейін', tomorrow: 'Ертең', when: 'Уақытты таңдау',
    bot: 'Telegram-ға хабарлама жіберу', remove: 'Еске салудан бас тарту', optIn: 'Баптаулардан Telegram хабарламаларын қосыңыз.',
    invalidTime: 'Алдағы уақытты таңдаңыз', saved: 'Еске салу сақталды', removed: 'Еске салу жойылды' },
  en: { title: 'Remind me', hour: 'In an hour', tomorrow: 'Tomorrow', when: 'Choose a time',
    bot: 'Send a Telegram notification', remove: 'Cancel reminder', optIn: 'Enable Telegram notifications in Settings.',
    invalidTime: 'Choose a time in the future', saved: 'Reminder saved', removed: 'Reminder cancelled' },
};

function localValue(date: Date) {
  const time = [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':');
  return `${localDayKey(date)}T${time}`;
}

export function PostReminderButton({ source, postId, className }: { source: Source; postId: string; className?: string }) {
  const { lang } = useI18n();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" aria-label={labels[lang].title} title={labels[lang].title}
      className={className ?? 'motion-tap grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-neutral-soft focus-visible:ring-2 focus-visible:ring-accent'}
      onClick={() => setOpen(true)}><Icon name="notifications" size={20} /></button>
    {open && <ReminderDialog source={source} postId={postId} close={() => setOpen(false)} />}
  </>;
}

function ReminderDialog({ source, postId, close }: { source: Source; postId: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { lang, t } = useI18n();
  const { me } = useSession();
  const feedback = useFeedback();
  const cache = useQueryClient();
  const copy = labels[lang];
  const path = `/me/post-reminders/${source}/${postId}`;
  const current = useQuery({
    queryKey: ['post-reminder', me?.id, source, postId],
    queryFn: ({ signal }) => api<{ reminder: PostReminder | null }>(path, { signal }),
    gcTime: 0,
    retry: false,
  });
  const [selection, setSelection] = useState<string>();
  const [notify, setNotify] = useState<boolean>();
  const [invalid, setInvalid] = useState(false);
  const reminder = current.data?.reminder;
  const when = selection ?? (reminder ? localValue(new Date(reminder.due_at)) : '');
  const bot = notify ?? reminder?.bot ?? false;
  const mutation = useMutation({
    mutationFn: (dueAt: Date | null) => dueAt
      ? api(path, { method: 'PUT', body: { due_at: dueAt.toISOString(), bot } })
      : api(path, { method: 'DELETE' }),
    onSuccess: (_, dueAt) => {
      void cache.invalidateQueries({ queryKey: ['today', me?.id] });
      feedback(dueAt ? copy.saved : copy.removed);
      close();
    },
  });

  useEffect(() => {
    const node = dialog.current!;
    const active = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (active instanceof HTMLElement && active.isConnected) active.focus({ preventScroll: true });
    };
  }, []);

  const change = (value: string) => {
    setInvalid(false);
    mutation.reset();
    setSelection(value);
  };
  return createPortal(<dialog ref={dialog} aria-label={copy.title} className="report-sheet motion-dialog" data-no-pull-refresh
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <BackButton onClick={close} />
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-headline-md text-ink">{copy.title}</h2>
        <button type="button" onClick={close} aria-label={t('close')} className="grid size-11 place-items-center text-ink-2"><Icon name="close" /></button>
      </div>
      {current.isPending && <p role="status" className="text-ink-2">{t('loading')}</p>}
      {current.isError && <button type="button" className="min-h-11 text-accent" onClick={() => void current.refetch()}>{t('retry')}</button>}
      {current.data && <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        const date = new Date(when);
        if (!(+date > Date.now()) || localValue(date) !== when) setInvalid(true);
        else if (!mutation.isPending) mutation.mutate(date);
      }}>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton disabled={mutation.isPending} onClick={() => change(localValue(new Date(Date.now() + 3_600_000)))}>{copy.hour}</SecondaryButton>
          <SecondaryButton disabled={mutation.isPending} onClick={() => {
            const next = new Date();
            next.setDate(next.getDate() + 1);
            next.setHours(9, 0, 0, 0);
            change(localValue(next));
          }}>{copy.tomorrow}</SecondaryButton>
        </div>
        <label className="flex flex-col gap-1 text-caption text-ink-2">
          {copy.when}
          <input type="datetime-local" value={when} min={localValue(new Date())} required disabled={mutation.isPending}
            onChange={event => change(event.target.value)} className="min-h-11 w-full rounded-xl bg-neutral-soft px-3 text-body text-ink" />
        </label>
        <label className="flex min-h-11 items-center gap-3 text-body-secondary text-ink">
          <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={bot} disabled={mutation.isPending}
            onChange={event => { setNotify(event.target.checked); mutation.reset(); }} />{copy.bot}
        </label>
        {invalid && <FieldError>{copy.invalidTime}</FieldError>}
        {mutation.error && <FieldError>{mutation.error instanceof ApiError && mutation.error.code === 'bot_opt_in' ? copy.optIn
          : mutation.error instanceof ApiError && mutation.error.code === 'reminder_time' ? copy.invalidTime
            : t('saveFailed')}</FieldError>}
        <PrimaryButton type="submit" full progress={mutation.isPending}>{t('save')}</PrimaryButton>
        {reminder && <SecondaryButton disabled={mutation.isPending} full onClick={() => mutation.mutate(null)}>{copy.remove}</SecondaryButton>}
      </form>}
    </div>
  </dialog>, document.body);
}
