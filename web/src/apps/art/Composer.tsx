import { useState, type ChangeEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api, apiUpload } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { useArtQuery } from './api';
import { ArtImage, ErrorMessage, SensitiveToggle } from './components';
import { artPath, completeTag, coverFirst, moveItem, splitTags, type Picture, type Post, type Profile } from './model';
import { useArtUnsaved } from './unsaved';

export function Composer() {
  const t = useT(); const { me } = useSession(); const navigate = useNavigate(); const cache = useQueryClient();
  const profile = useArtQuery<Profile>(`/profiles/${me!.id}`); const [title, setTitle] = useState(''); const [caption, setCaption] = useState(''); const [tagText, setTagText] = useState(''); const [section, setSection] = useState(''); const [pictures, setPictures] = useState<Picture[]>([]);
  const upload = useMutation({ mutationFn: (file: File) => apiUpload<Picture>('/art/media', file, file.type), onSuccess: data => setPictures(items => [...items, data]) });
  const remove = useMutation({ mutationFn: (id: string) => api(`/art/media/${id}`, { method: 'DELETE' }), onSuccess: (_, id) => setPictures(items => items.filter(p => p.id !== id)) });
  const [feedbackQuestion, setFeedbackQuestion] = useState('');
  const [nsfw, setNsfw] = useState(false);
  const publish = useMutation({ mutationFn: () => api<Post>('/art/posts', { method: 'POST', body: { title, caption, feedback_question: feedbackQuestion.trim(), nsfw, tags: splitTags(tagText), section, pictures: pictures.map(p => p.id) } }), onSuccess: async post => { await cache.invalidateQueries({ queryKey: ['art'] }); navigate(`${artPath}/post/${post.id}`, { replace: true }); } });
  const busy = upload.isPending || remove.isPending || publish.isPending;
  useArtUnsaved(!!(title || caption || tagText || feedbackQuestion || nsfw || pictures.length));
  function pick(event: ChangeEvent<HTMLInputElement>) { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload.mutate(file); }
  const suggestions = useArtQuery<string[]>(`/tags?q=${encodeURIComponent(splitTags(tagText).at(-1) ?? '')}`, tagText.length > 0);
  return <div className="art-page"><form className="art-form art-composer" onSubmit={event => { event.preventDefault(); if (!pictures.length) return; publish.mutate(); }}>
    <span className="art-eyebrow">SruArt / {t('artNew')}</span><h1>{t('artFinished')}</h1><p className="art-hint">{t('artImageHint')}</p>
    {pictures[0] ? <div className="art-upload-cover"><ArtImage id={pictures[0].id} alt={t('artFinished')} /><span>{t('artFinished')}</span></div> : <label className="art-upload"><Icon name="image" size={40} /><strong>{t('artChoose')}</strong><input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={pick} /></label>}
    <ErrorMessage error={upload.error || remove.error || publish.error} />
    {pictures.length > 0 && <><h2>{t('artProcess')}</h2><div className="art-upload-strip">{pictures.map((picture, index) => <div key={picture.id}><ArtImage id={picture.id} /><span>{index === 0 ? t('artFinished') : `${t('artProcess')} ${index}`}</span><div className="art-upload-actions">
      {index > 0 && <button type="button" title={t('artCover')} disabled={busy} onClick={() => setPictures(items => coverFirst(items, picture.id))}><Icon name="star" size={18} /></button>}
      {index > 1 && <button type="button" title={t('artUp')} disabled={busy} onClick={() => setPictures(items => moveItem(items, index, index - 1))}><Icon name="chevron_left" size={18} /></button>}
      <button type="button" title={t('artRemove')} disabled={busy} onClick={() => remove.mutate(picture.id)}><Icon name="delete" size={18} /></button></div></div>)}
    </div>{pictures.length < 6 && <label className={`art-button art-secondary ${busy ? 'disabled' : ''}`}><Icon name="add" size={18} />{t(upload.isPending ? 'artLoading' : 'artAddProcess')}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={pick} /></label>}</>}
    <label>{t('artOptionalTitle')}<input value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
    <label>{t('artCaption')}<textarea value={caption} rows={4} maxLength={2000} onChange={e => setCaption(e.target.value)} /></label>
    <label>{t('artFeedbackOptional')}<input value={feedbackQuestion} maxLength={240} placeholder={t('artFeedbackExample')} onChange={event => setFeedbackQuestion(event.target.value)} /></label>
    <label>{t('artTags')}<input value={tagText} maxLength={400} placeholder={t('artTagsHint')} onChange={e => setTagText(e.target.value)} /></label>
    {!!suggestions.data?.length && <div className="art-tags">{suggestions.data.filter(tag => !splitTags(tagText).includes(tag)).slice(0, 5).map(tag => <button type="button" key={tag} onClick={() => setTagText(text => completeTag(text, tag))}>#{tag}</button>)}</div>}
    <label>{t('artSection')}<select value={section} onChange={e => setSection(e.target.value)}><option value="">{t('artNoSection')}</option>{profile.data?.settings.sections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <SensitiveToggle checked={nsfw} disabled={busy} onChange={setNsfw} />
    <button type="submit" className="art-button" disabled={busy || !pictures.length}>{t(publish.isPending ? 'artBusy' : 'artPublish')}</button>
  </form></div>;
}
