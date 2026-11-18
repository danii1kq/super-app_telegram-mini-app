import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api, apiUpload } from '@/shared/api/client';
import { useT, type DictKey } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { useArtPages, useArtQuery } from './api';
import { ArtImage, Dialog, ErrorMessage, More } from './components';
import { ProfileGallery } from './Gallery';
import { artPath, moveItem, presets, splitTags, type Picture, type Post, type Profile, type Settings } from './model';
import { useArtUnsaved } from './unsaved';

export function ProfileEditor() {
  const { me } = useSession(); const t = useT(); const profile = useArtQuery<Profile>(`/profiles/${me!.id}`);
  return <div className="art-page"><ErrorMessage error={profile.error} />{profile.isPending && <p role="status">{t('artLoading')}</p>}{profile.data && <Editor profile={profile.data} />}</div>;
}
function Editor({ profile }: { profile: Profile }) {
  const t = useT(); const navigate = useNavigate(); const cache = useQueryClient(); const [p, setP] = useState<Settings>(() => structuredClone(profile.settings)); const [tagText, setTagText] = useState(p.tags.join(' '));
  const [previewOpen, setPreviewOpen] = useState(false);
  const posts = useArtPages<Post>(`/feed?author=${profile.id}`); const items = posts.data?.pages.flatMap(page => page.items) ?? [];
  const upload = useMutation({ mutationFn: ({ file }: { file: File; field: 'avatar' | 'banner' | 'background_image' }) => apiUpload<Picture>('/art/media', file, file.type), onSuccess: (picture, variables) => setP(value => ({ ...value, [variables.field]: picture.id })) });
  const save = useMutation({ mutationFn: () => api<Profile>('/art/profile', { method: 'PUT', body: { ...p, tags: splitTags(tagText) } }), onSuccess: async () => { await cache.invalidateQueries({ queryKey: ['art'] }); navigate(`${artPath}/gallery/${profile.id}`); } });
  const busy = save.isPending || upload.isPending;
  useArtUnsaved(JSON.stringify(p) !== JSON.stringify(profile.settings) || tagText !== profile.settings.tags.join(' '));
  function template() {
    const canvas = document.createElement('canvas'); canvas.width = 1500; canvas.height = 500;
    const ctx = canvas.getContext('2d'); if (!ctx) return; ctx.fillStyle = '#f6f3ed'; ctx.fillRect(0, 0, 1500, 500); ctx.strokeStyle = '#b8b4ac'; ctx.setLineDash([12, 12]); ctx.strokeRect(60, 40, 1380, 420); ctx.fillStyle = '#55524c'; ctx.font = '32px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('1500 × 500 px', 750, 250);
    canvas.toBlob(blob => { if (!blob) return; const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'SruArt-banner-1500x500.png'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }, 'image/png');
  }
  const workSelect = (value: string, change: (id: string) => void) => <select value={value} onChange={e => change(e.target.value)}><option value="">{t('artNone')}</option>{value && !items.some(post => post.id === value) && <option value={value}>#{value}</option>}{items.map(post => <option key={post.id} value={post.id}>{post.title}</option>)}</select>;
  const labels: Record<string, DictKey> = { bio: 'artAbout', pinned: 'artPinned', categories: 'artCategories', gallery: 'artWorks' };
  return <div className="art-editor"><form className="art-form" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <span className="art-eyebrow">SruArt / {t('artEdit')}</span><h1>{t('artEditTitle')}</h1>
    <ErrorMessage error={save.error || upload.error || posts.error} />
    <label>{t('artName')}<input value={p.name} maxLength={80} onChange={e => setP({ ...p, name: e.target.value })} /></label>
    <label>{t('artBio')}<textarea value={p.bio} rows={3} maxLength={1000} onChange={e => setP({ ...p, bio: e.target.value })} /></label>
    <label>{t('artTags')}<input value={tagText} maxLength={400} placeholder={t('artTagsHint')} onChange={e => setTagText(e.target.value)} /></label>
    <label>{t('artStatus')}<select value={p.status} onChange={e => setP({ ...p, status: e.target.value as Settings['status'] })}>{(['', 'commissions', 'personal', 'collab'] as const).map((value, index) => <option key={value} value={value}>{t((['artStatusNone', 'artCommissions', 'artPersonal', 'artCollab'] as const)[index]!)}</option>)}</select></label>
    <fieldset><legend>{t('artBanner')}</legend><p className="art-hint">{t('artBannerHint')}</p><button type="button" className="art-link" onClick={template}><Icon name="download" size={18} />{t('artTemplate')}</button>
      {(['banner', 'avatar', 'background_image'] as const).map(field => <div className="art-profile-upload" key={field}>{p[field] && <ArtImage id={p[field]} />}<label className="art-button art-secondary">{t(field === 'banner' ? 'artBanner' : field === 'avatar' ? 'artAvatar' : 'artBackgroundImage')}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload.mutate({ field, file }); }} /></label>{p[field] && <button type="button" className="art-icon" aria-label={t('artRemove')} disabled={busy} onClick={() => setP({ ...p, [field]: '' })}><Icon name="close" /></button>}</div>)}
    </fieldset>
    <fieldset><legend>{t('artColors')}</legend><div className="art-row">{Object.entries(presets).map(([name, theme]) => <button type="button" className="art-button art-secondary" key={name} onClick={() => setP({ ...p, theme: { ...theme } })}>{t(name === 'dark' ? 'artDark' : 'artSketchbook')}</button>)}</div>
      <div className="art-color-controls">{(['background', 'text', 'accent'] as const).map((key, index) => <label key={key}>{t((['artBackground', 'artText', 'artAccent'] as const)[index]!)}<input type="color" value={p.theme[key]} onChange={e => setP({ ...p, theme: { ...p.theme, [key]: e.target.value } })} /></label>)}</div>
      <label>{t('artFont')}<select value={p.theme.font} onChange={e => setP({ ...p, theme: { ...p.theme, font: e.target.value as Settings['theme']['font'] } })}><option value="sans">{t('artSans')}</option><option value="serif">{t('artSerif')}</option><option value="mono">{t('artMono')}</option></select></label>
      <label>{t('artLayout')}<select value={p.theme.layout} onChange={e => setP({ ...p, theme: { ...p.theme, layout: e.target.value as Settings['theme']['layout'] } })}><option value="grid">{t('artGrid')}</option><option value="large">{t('artLarge')}</option></select></label>
      <label>{t('artRadius')} · {p.theme.radius}px<input type="range" min={0} max={32} value={p.theme.radius} onChange={e => setP({ ...p, theme: { ...p.theme, radius: Number(e.target.value) } })} /></label>
      <label className="art-check"><input type="checkbox" checked={p.theme.border} onChange={e => setP({ ...p, theme: { ...p.theme, border: e.target.checked } })} />{t('artBorder')}</label>
    </fieldset>
    <fieldset><legend>{t('artCategories')}</legend>{p.sections.map((c, index) => <div className="art-editor-section" key={c.id}><label>{t('artCategoryName')}<input value={c.name} maxLength={40} required onChange={e => setP({ ...p, sections: p.sections.map(section => section.id === c.id ? { ...section, name: e.target.value } : section) })} /></label><label>{t('artCategoryCover')}{workSelect(c.cover, cover => setP({ ...p, sections: p.sections.map(section => section.id === c.id ? { ...section, cover } : section) }))}</label>
      <div className="art-row"><button type="button" className="art-icon" aria-label={t('artUp')} disabled={index === 0} onClick={() => setP({ ...p, sections: moveItem(p.sections, index, index - 1) })}><Icon name="expand_less" /></button><button type="button" className="art-icon" aria-label={t('artDown')} disabled={index === p.sections.length - 1} onClick={() => setP({ ...p, sections: moveItem(p.sections, index, index + 1) })}><Icon name="expand_more" /></button><button type="button" className="art-link" onClick={() => setP({ ...p, sections: p.sections.filter(section => section.id !== c.id) })}>{t('artRemove')}</button></div></div>)}
      {p.sections.length < 12 && <button type="button" className="art-button art-secondary" onClick={() => setP({ ...p, sections: [...p.sections, { id: crypto.randomUUID(), name: '', cover: '' }] })}>{t('artAddCategory')}</button>}
    </fieldset>
    <label>{t('artPinned')}{workSelect(p.pinned, pinned => setP({ ...p, pinned }))}</label><More hasMore={posts.hasNextPage} busy={posts.isFetchingNextPage} load={() => void posts.fetchNextPage()} />
    <fieldset><legend>{t('artBlocks')}</legend>{p.blocks.map((block, index) => <div className="art-block-order" key={block}><span>{t(labels[block]!)}</span><button type="button" className="art-icon" disabled={index === 0} aria-label={t('artUp')} onClick={() => setP({ ...p, blocks: moveItem(p.blocks, index, index - 1) })}><Icon name="expand_less" /></button><button type="button" className="art-icon" disabled={index === p.blocks.length - 1} aria-label={t('artDown')} onClick={() => setP({ ...p, blocks: moveItem(p.blocks, index, index + 1) })}><Icon name="expand_more" /></button></div>)}</fieldset>
    <ErrorMessage error={save.error || upload.error} /><div className="art-editor-save"><button type="button" className="art-button art-secondary art-preview-trigger" onClick={() => setPreviewOpen(true)}>{t('artPreview')}</button><button type="submit" className="art-button" disabled={busy}>{t(busy ? 'artBusy' : 'artSaveChanges')}</button></div>
  </form><aside className="art-preview"><h2>{t('artPreview')}</h2><div inert><ProfileGallery profile={{ ...profile, settings: { ...p, tags: splitTags(tagText) } }} posts={items} preview /></div></aside>{previewOpen && <Dialog title={t('artPreview')} onClose={() => setPreviewOpen(false)}><div inert><ProfileGallery profile={{ ...profile, settings: { ...p, tags: splitTags(tagText) } }} posts={items} preview /></div></Dialog>}</div>;
}
