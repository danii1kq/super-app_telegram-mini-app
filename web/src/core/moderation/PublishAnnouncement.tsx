import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { newsCopy } from '@/core/profile/newsCopy';
import { api } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { Banner, Card, PrimaryButton, SecondaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';

type Draft = { title: string; body: string; request_id: string };
const fieldClass = 'w-full rounded-xl bg-neutral-soft px-3 py-2.5 text-ink focus-visible:ring-2 focus-visible:ring-accent';

export default function PublishAnnouncement() {
  const { lang, t } = useI18n();
  const copy = newsCopy[lang];
  const feedback = useFeedback();
  const cache = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [preview, setPreview] = useState(false);
  const draft = useRef<Draft>(undefined);
  const saving = useRef(false);
  const publish = useMutation({
    mutationFn: (body: Draft) => api('/admin/announcements', { method: 'POST', body }),
    onSuccess: () => {
      setPreview(false);
      setTitle('');
      setBody('');
      draft.current = undefined;
      void cache.invalidateQueries({ queryKey: ['announcements'] });
      feedback(copy.published);
    },
    onSettled: () => { saving.current = false; },
  });

  return <Card className="gap-3 p-4">
    {preview && draft.current ? <>
      <h2 className="text-body-strong">{copy.preview}</h2>
      <div className="grid gap-2 rounded-xl border border-line p-3">
        <h3 className="text-headline-md [overflow-wrap:anywhere]">{draft.current.title}</h3>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{draft.current.body}</p>
      </div>
      <p className="text-caption text-ink-2">{copy.audience}</p>
      {publish.isError && <Banner tone="danger" icon="error" title={t('saveFailed')} />}
      <div className="flex flex-wrap gap-2">
        <SecondaryButton disabled={publish.isPending} onClick={() => setPreview(false)}>{t('edit')}</SecondaryButton>
        <PrimaryButton progress={publish.isPending} onClick={() => {
          if (!draft.current || saving.current) return;
          saving.current = true;
          publish.mutate(draft.current);
        }}>{copy.publish}</PrimaryButton>
      </div>
    </> : <form className="grid gap-3" onSubmit={event => {
      event.preventDefault();
      const nextTitle = title.trim(), nextBody = body.trim();
      if (!nextTitle || !nextBody) return;
      if (draft.current?.title !== nextTitle || draft.current.body !== nextBody) {
        draft.current = { title: nextTitle, body: nextBody, request_id: crypto.randomUUID() };
      }
      publish.reset();
      setPreview(true);
    }}>
      <label className="grid gap-1 text-caption text-ink-2">{copy.heading}
        <input className={fieldClass} maxLength={120} required value={title} onChange={event => setTitle(event.target.value)} />
      </label>
      <label className="grid gap-1 text-caption text-ink-2">{copy.body}
        <textarea className={fieldClass} rows={6} maxLength={2000} required value={body} onChange={event => setBody(event.target.value)} />
      </label>
      <PrimaryButton type="submit" disabled={!title.trim() || !body.trim()}>{copy.preview}</PrimaryButton>
    </form>}
  </Card>;
}
