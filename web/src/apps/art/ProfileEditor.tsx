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
import { artPath, contrast, defaultTheme, editableSettings, moveItem, presets, splitTags, type Picture, type Post, type Profile, type Settings, type Theme } from './model';
import { useArtUnsaved } from './unsaved';

const panels = { identity: 'artIdentity', style: 'artStyle', structure: 'artStructure' } as const;
const blockLabels: Record<string, DictKey> = { bio: 'artAbout', pinned: 'artPinned', categories: 'artCategories', gallery: 'artWorks', links: 'artLinks' };
const presetLabels: Record<keyof typeof presets, DictKey> = {
  sketchbook: 'artSketchbook', dark: 'artDark', blueprint: 'artBlueprint', rose: 'artRose', studio: 'artStudio',
  midnight: 'artMidnight', atelier: 'artAtelier',
};
const imageLabels = { banner: 'artBanner', avatar: 'artAvatar', background_image: 'artBackgroundImage' } as const;
const imageSizes = { avatar: '512 × 512 px', banner: '1500 × 500 px', background_image: '1080 × 1920 px' } as const;
type ImageField = keyof typeof imageLabels;

export function ProfileEditor() {
  const { me } = useSession();
  const t = useT();
  const profile = useArtQuery<Profile>('/profiles/' + me!.id);
  return <div className="art-page">
    <ErrorMessage error={profile.error} />
    {profile.isPending && <p role="status">{t('artLoading')}</p>}
    {profile.data && <Editor profile={profile.data} />}
  </div>;
}

function Options<T extends string>({ label, value, options, change }: {
  label: DictKey; value: T; options: Record<T, DictKey>; change: (value: T) => void;
}) {
  const t = useT();
  return <label>{t(label)}
    <select value={value} onChange={e => change(e.target.value as T)}>
      {(Object.entries(options) as [T, DictKey][]).map(([key, text]) => <option key={key} value={key}>{t(text)}</option>)}
    </select>
  </label>;
}

function Slider({ label, value, min, max, unit, change }: {
  label: DictKey; value: number; min: number; max: number; unit: string; change: (value: number) => void;
}) {
  const t = useT();
  return <label className="art-style-slider">
    <span>{t(label)} <span>{value}{unit}</span></span>
    <input type="range" min={min} max={max} value={value} onChange={e => change(e.target.valueAsNumber)} />
  </label>;
}

function downloadTemplate() {
  const canvas = document.createElement('canvas');
  canvas.width = 1500;
  canvas.height = 500;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#f6f3ed';
  ctx.fillRect(0, 0, 1500, 500);
  ctx.strokeStyle = '#b8b4ac';
  ctx.setLineDash([12, 12]);
  ctx.strokeRect(60, 40, 1380, 420);
  ctx.fillStyle = '#55524c';
  ctx.font = '32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('1500 × 500 px', 750, 250);
  canvas.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'SruArt-banner-1500x500.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

function Editor({ profile }: { profile: Profile }) {
  const t = useT();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [initial] = useState(() => editableSettings(profile.settings));
  const [p, setP] = useState(() => structuredClone(initial));
  const [tagText, setTagText] = useState(p.tags.join(' '));
  const [panel, setPanel] = useState<keyof typeof panels>('identity');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [invalid, setInvalid] = useState<DictKey | null>(null);
  const posts = useArtPages<Post>('/feed?author=' + profile.id);
  const items = posts.data?.pages.flatMap(page => page.items) ?? [];

  const upload = useMutation({
    mutationFn: ({ file }: { file: File; field: ImageField }) => apiUpload<Picture>('/art/media', file, file.type),
    onSuccess: (picture, { field }) => setP(value => ({ ...value, [field]: picture.id })),
  });
  const save = useMutation({
    mutationFn: (settings: Settings) => api<Profile>('/art/profile', { method: 'PUT', body: settings }),
    onSuccess: result => {
      cache.setQueryData(['art', profile.id, '/profiles/' + result.id], result);
      void cache.invalidateQueries({ queryKey: ['art'] });
      navigate(artPath + '/gallery/' + result.id);
    },
  });
  const busy = save.isPending || upload.isPending;
  const dirty = JSON.stringify(p) !== JSON.stringify(initial) || tagText !== initial.tags.join(' ');
  useArtUnsaved(dirty || upload.isPending);

  function changeTheme<K extends keyof Theme>(key: K, value: Theme[K]) {
    setP(previous => ({ ...previous, theme: { ...previous.theme, [key]: value } }));
  }
  function editSection(id: string, patch: Partial<Settings['sections'][number]>) {
    setP(previous => ({ ...previous, sections: previous.sections.map(section => section.id === id ? { ...section, ...patch } : section) }));
  }
  function editLink(index: number, patch: Partial<Settings['links'][number]>) {
    setP(previous => ({ ...previous, links: previous.links.map((link, i) => i === index ? { ...link, ...patch } : link) }));
  }
  function submit() {
    if (busy) return;
    if (p.sections.some(section => !section.name.trim())) {
      setInvalid('artFixSection');
      setPanel('structure');
      return;
    }
    const links = p.links.map(({ label, url }) => ({ label: label.trim(), url: url.trim() }));
    if (links.some(({ label, url }) => {
      try {
        const parsed = new URL(url);
        return !label || !/^https:\/\//i.test(url) || /[\s\\]/u.test(url) || !parsed.hostname || !!parsed.username || !!parsed.password;
      } catch {
        return true;
      }
    })) {
      setInvalid('artInvalidLink');
      setPanel('identity');
      return;
    }
    setInvalid(null);
    save.mutate({ ...p, links, tags: splitTags(tagText) });
  }

  const preview = <ProfileGallery profile={{ ...profile, settings: { ...p, tags: splitTags(tagText) } }} posts={items} preview />;
  const workSelect = (value: string, change: (id: string) => void) => <select value={value} onChange={e => change(e.target.value)}>
    <option value="">{t('artNone')}</option>
    {value && !items.some(post => post.id === value) && <option value={value}>#{value}</option>}
    {items.map(post => <option key={post.id} value={post.id}>{post.title || t('artUntitled')}</option>)}
  </select>;

  return <div className="art-editor">
    <form className="art-form" noValidate onSubmit={event => { event.preventDefault(); submit(); }} onChange={() => setInvalid(null)}>
      <h1>{t('artEdit')}</h1>
      <div className="art-editor-tabs">
        {(Object.keys(panels) as (keyof typeof panels)[]).map(key => <button type="button" key={key}
          aria-pressed={panel === key} onClick={() => setPanel(key)}>{t(panels[key])}</button>)}
      </div>
      <ErrorMessage error={save.error || upload.error || posts.error} />
      {invalid && <p role="alert" className="art-error">{t(invalid)}</p>}
      {panel === 'identity' && <div className="art-editor-panel">
        <label>{t('artName')}<input value={p.name} maxLength={80} onChange={e => setP({ ...p, name: e.target.value })} /></label>
        <label>{t('artTagline')}<input value={p.tagline} maxLength={100} onChange={e => setP({ ...p, tagline: e.target.value })} /></label>
        <label>{t('artBio')}<textarea value={p.bio} rows={4} maxLength={1000} onChange={e => setP({ ...p, bio: e.target.value })} /></label>
        <label>{t('artTags')}<input value={tagText} maxLength={400} placeholder={t('artTagsHint')} onChange={e => setTagText(e.target.value)} /></label>
        <Options label="artStatus" value={p.status} options={{ '': 'artStatusNone', commissions: 'artCommissions', personal: 'artPersonal', collab: 'artCollab' }}
          change={status => setP({ ...p, status })} />
        <fieldset>
          <legend>{t('artLinks')}</legend>
          {p.links.map((link, index) => <div className="art-editor-section" key={index}>
            <label>{t('artLinkLabel')}<input value={link.label} maxLength={60} onChange={e => editLink(index, { label: e.target.value })} /></label>
            <label>{t('artLinkURL')}<input type="url" value={link.url} maxLength={500} autoCapitalize="none" onChange={e => editLink(index, { url: e.target.value })} /></label>
            <button className="art-link" type="button" onClick={() => {
              setInvalid(null);
              setP({ ...p, links: p.links.filter((_, i) => i !== index) });
            }}>{t('artRemove')}</button>
          </div>)}
          {p.links.length < 4 && <button type="button" className="art-button art-secondary" onClick={() => setP({ ...p, links: [...p.links, { label: '', url: '' }] })}>
            <Icon name="add" size={18} />{t('artAddLink')}
          </button>}
        </fieldset>
      </div>}
      {panel === 'style' && <div className="art-editor-panel">
        <div className="art-presets">
          {(Object.keys(presets) as (keyof typeof presets)[]).map(key => {
            const theme = presets[key];
            const selected = Object.entries(theme).every(([field, value]) => p.theme[field as keyof Theme] === value);
            let background = theme.background;
            if (theme.background_style === 'gradient') {
              background = `linear-gradient(145deg, ${theme.background}, color-mix(in srgb, ${theme.background} 70%, ${theme.accent}))`;
            } else if (theme.background_style === 'glow') {
              background = `radial-gradient(ellipse at 85% 15%, color-mix(in srgb, ${theme.accent} 42%, transparent), transparent 75%), ${theme.background}`;
            }
            return <button type="button" key={key} className="art-preset" aria-pressed={selected}
              onClick={() => setP({ ...p, theme: { ...theme } })}>
              <span className="art-preset-sample" style={{ background, color: theme.text }}>
                <span className="art-preset-ink">Aa</span>
                <span className="art-preset-accent" style={{ background: theme.accent }} />
              </span>
              <span>{t(presetLabels[key])}</span>
            </button>;
          })}
        </div>
        <fieldset>
          <legend>{t('artHeaderLayout')}</legend>
          <Options label="artHeaderLayout" value={p.theme.header} options={{ classic: 'artClassic', centered: 'artCentered', minimal: 'artMinimal' }}
            change={value => changeTheme('header', value)} />
          <Options label="artAvatarShape" value={p.theme.avatar_shape} options={{ circle: 'artCircle', rounded: 'artRounded', square: 'artSquare' }}
            change={value => changeTheme('avatar_shape', value)} />
          <Options label="artBannerHeight" value={p.theme.banner_height}
            options={{ classic: 'artBannerStandard', compact: 'artBannerCompact', tall: 'artBannerTall', hidden: 'artBannerHidden' }}
            change={value => changeTheme('banner_height', value)} />
          {(['avatar', 'banner', 'background_image'] as const).map(field => <div className="art-profile-upload" key={field}>
            {p[field] && <ArtImage id={p[field]} avatar={field === 'avatar'} />}
            <label className={`art-button art-secondary${busy ? ' disabled' : ''}`} aria-disabled={busy}>
              <Icon name={field === 'avatar' ? 'person' : field === 'banner' ? 'image' : 'palette'} size={22} />
              <span className="art-upload-label">
                <strong>{t(imageLabels[field])}</strong>
                <small>{t('artRecommendedSize')} {imageSizes[field]}</small>
              </span>
              <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) upload.mutate({ field, file });
              }} />
            </label>
            {p[field] && <button type="button" className="art-icon" aria-label={t('artRemove') + ' · ' + t(imageLabels[field])}
              disabled={busy} onClick={() => setP({ ...p, [field]: '' })}><Icon name="close" /></button>}
          </div>)}
          <p className="art-hint">{t('artBannerHint')}</p>
          <button type="button" className="art-link" onClick={downloadTemplate}><Icon name="download" size={18} />{t('artTemplate')}</button>
          {p.banner && p.theme.banner_height !== 'hidden' && <Options label="artBannerFit" value={p.theme.banner_fit} options={{ cover: 'artFill', contain: 'artContain' }}
            change={value => changeTheme('banner_fit', value)} />}
          {p.banner && p.theme.banner_height !== 'hidden' && p.theme.banner_fit === 'cover' && <>
            <Slider label="artBannerX" value={p.theme.banner_x} min={0} max={100} unit="%" change={value => changeTheme('banner_x', value)} />
            <Slider label="artBannerY" value={p.theme.banner_y} min={0} max={100} unit="%" change={value => changeTheme('banner_y', value)} />
          </>}
        </fieldset>
        <fieldset>
          <legend>{t('artColors')}</legend>
          <div className="art-color-controls">{(['background', 'text', 'accent'] as const).map((key, index) => <label key={key}>
            {t((['artBackground', 'artText', 'artAccent'] as const)[index]!)}
            <input type="color" value={p.theme[key]} onChange={e => changeTheme(key, e.target.value)} />
          </label>)}</div>
          {contrast(p.theme.background, p.theme.text) < 4.5 && <p className="art-hint" role="status">{t('artContrast')}</p>}
          <Options label="artBackgroundStyle" value={p.theme.background_style}
            options={{ solid: 'artBackgroundSolid', gradient: 'artBackgroundGradient', glow: 'artBackgroundGlow' }}
            change={value => changeTheme('background_style', value)} />
          <Options label="artPattern" value={p.theme.pattern} options={{ none: 'artPatternNone', dots: 'artPatternDots', grid: 'artPatternGrid', paper: 'artPatternPaper' }}
            change={value => changeTheme('pattern', value)} />
          {p.background_image && <Slider label="artBackgroundStrength" value={p.theme.background_opacity} min={0} max={70} unit="%" change={value => changeTheme('background_opacity', value)} />}
          <Options label="artFont" value={p.theme.font} options={{ sans: 'artSans', serif: 'artSerif', mono: 'artMono' }}
            change={value => changeTheme('font', value)} />
          <Options label="artPanelStyle" value={p.theme.panel_style}
            options={{ classic: 'artClassic', framed: 'artPanelFramed', open: 'artPanelOpen' }}
            change={value => changeTheme('panel_style', value)} />
        </fieldset>
        <fieldset>
          <legend>{t('artWorks')}</legend>
          <Options label="artLayout" value={p.theme.layout} options={{ grid: 'artGrid', uniform: 'artUniform', masonry: 'artMasonry', large: 'artLarge' }}
            change={value => changeTheme('layout', value)} />
          <Slider label="artGap" value={p.theme.gap} min={8} max={32} unit=" px" change={value => changeTheme('gap', value)} />
          <Slider label="artRadius" value={p.theme.radius} min={0} max={32} unit=" px" change={value => changeTheme('radius', value)} />
          <label className="art-check"><input type="checkbox" checked={p.theme.border} onChange={e => changeTheme('border', e.target.checked)} />{t('artBorder')}</label>
          <label className="art-check"><input type="checkbox" checked={p.theme.hide_titles} onChange={e => changeTheme('hide_titles', e.target.checked)} />{t('artHideTitles')}</label>
        </fieldset>
        <button type="button" className="art-link" onClick={() => setP({ ...p, theme: { ...defaultTheme } })}>{t('artResetStyle')}</button>
      </div>}
      {panel === 'structure' && <div className="art-editor-panel">
        <fieldset>
          <legend>{t('artCategories')}</legend>
          {p.sections.map((section, index) => <div className="art-editor-section" key={section.id}>
            <label>{t('artCategoryName')}<input value={section.name} maxLength={40} onChange={e => editSection(section.id, { name: e.target.value })} /></label>
            <label>{t('artSectionDescription')}<textarea value={section.description ?? ''} rows={2} maxLength={120} onChange={e => editSection(section.id, { description: e.target.value })} /></label>
            <label>{t('artCategoryCover')}{workSelect(section.cover, cover => editSection(section.id, { cover }))}</label>
            <div className="art-row">
              <Reorder index={index} length={p.sections.length} move={to => setP({ ...p, sections: moveItem(p.sections, index, to) })} />
              <button type="button" className="art-link" onClick={() => {
                setInvalid(null);
                setP({ ...p, sections: p.sections.filter(item => item.id !== section.id) });
              }}>{t('artRemove')}</button>
            </div>
          </div>)}
          {p.sections.length < 12 && <button type="button" className="art-button art-secondary" onClick={() => setP({
            ...p, sections: [...p.sections, { id: crypto.randomUUID(), name: '', description: '', cover: '' }],
          })}><Icon name="add" size={18} />{t('artAddCategory')}</button>}
        </fieldset>
        <label>{t('artPinned')}{workSelect(p.pinned, pinned => setP({ ...p, pinned }))}</label>
        <More hasMore={posts.hasNextPage} busy={posts.isFetchingNextPage} load={() => void posts.fetchNextPage()} />
        <fieldset>
          <legend>{t('artBlocks')}</legend>
          {p.blocks.map((block, index) => <div className="art-block-order art-editor-block" key={block}>
            <div><strong>{t(blockLabels[block]!)}</strong>
              {block !== 'gallery' && <label className="art-check">
                <input type="checkbox" checked={!p.hidden_blocks.includes(block)} onChange={e => setP({
                  ...p, hidden_blocks: e.target.checked ? p.hidden_blocks.filter(value => value !== block) : [...p.hidden_blocks, block],
                })} />
                {t('artBlockVisible')}
              </label>}
            </div>
            <Reorder index={index} length={p.blocks.length} move={to => setP({ ...p, blocks: moveItem(p.blocks, index, to) })} />
          </div>)}
        </fieldset>
      </div>}
      <div className="art-editor-save">
        <button type="button" className="art-button art-secondary art-preview-trigger" onClick={() => setPreviewOpen(true)}>{t('artPreview')}</button>
        <button type="submit" className="art-button" disabled={busy || !dirty}>{t(busy ? 'artBusy' : 'artSaveChanges')}</button>
      </div>
    </form>
    <aside className="art-preview"><h2>{t('artPreview')}</h2><div inert>{preview}</div></aside>
    {previewOpen && <Dialog title={t('artPreview')} onClose={() => setPreviewOpen(false)}><div inert>{preview}</div></Dialog>}
  </div>;
}

function Reorder({ index, length, move }: { index: number; length: number; move: (index: number) => void }) {
  const t = useT();
  return <>
    <button type="button" className="art-icon" disabled={index === 0} aria-label={t('artUp')} onClick={() => move(index - 1)}><Icon name="expand_less" /></button>
    <button type="button" className="art-icon" disabled={index === length - 1} aria-label={t('artDown')} onClick={() => move(index + 1)}><Icon name="expand_more" /></button>
  </>;
}
