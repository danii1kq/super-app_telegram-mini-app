import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { apiBlob, ApiError } from '@/shared/api/client';
import { Icon } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import { useArtAction } from './api';
import { artPath, artworkTone, type Person } from './model';
import { BackButton } from '@/shared/telegram/hooks';

export function ArtImage({ id, alt = '', className = '', source = 'media', spoiler, full = false, avatar = false, ambient = false, onTone }: {
  id?: string; alt?: string; className?: string; source?: 'media' | 'contest-files';
  spoiler?: 'tap' | 'badge'; full?: boolean; avatar?: boolean; ambient?: boolean;
  onTone?: (tone: string) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const t = useT();
  useEffect(() => {
    if (full || !ref.current) return;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const observer = new IntersectionObserver(entries => setNear(!!entries[0]?.isIntersecting), { rootMargin: '180px 0px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [full]);
  const thumbnail = source === 'media' && !full;
  const size = avatar ? 'avatar' : 'preview';
  const path = `/art/${source}/${id}${thumbnail ? `?size=${size}` : ''}`;
  return <span ref={ref} className={`art-image ${className}${spoiler ? ' art-image-spoiler' : ambient ? ' art-image-ambient' : ''}`}>
    {id && ((near || full) ? <ArtImageContent path={path} alt={spoiler ? '' : alt} thumbnail={thumbnail} full={full} ambient={ambient && !spoiler} onTone={onTone} />
      : <span className="art-image-loading" aria-label={t('artLoading')} />)}
    {spoiler && <span className="art-spoiler-label">NSFW{spoiler === 'tap' && <small>{t('artRevealSensitive')}</small>}</span>}
  </span>;
}

function ArtImageContent({ path, alt, thumbnail, full, ambient, onTone }: {
  path: string; alt: string; thumbnail: boolean; full: boolean; ambient: boolean; onTone?: (tone: string) => void;
}) {
  const t = useT();
  const { me } = useSession();
  const { data, isError, refetch } = useQuery({
    queryKey: ['art-images', me?.id, path],
    queryFn: ({ signal }) => apiBlob(path, signal),
    enabled: Boolean(me),
    staleTime: thumbnail ? 30_000 : 0,
    gcTime: thumbnail ? 30_000 : 0,
    retry: (failures, error) => thumbnail && failures < 4 && error instanceof ApiError && error.status === 429,
    retryDelay: () => 1000 + Math.random() * 300,
  });
  const [image, setImage] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!data || isError) {
      setImage(undefined);
      return;
    }
    const url = URL.createObjectURL(data);
    setImage({ blob: data, url });
    return () => URL.revokeObjectURL(url);
  }, [data, isError]);
  if (isError) return <>
    <span role="img" title={t('artImageError')} aria-label={t('artImageError')}><Icon name="image" /></span>
    {full && <button type="button" className="art-button art-secondary" onClick={() => void refetch()}>{t('artRetry')}</button>}
  </>;
  return image && image.blob === data ? <>
    {ambient && <img src={image.url} className="art-image-glow" alt="" aria-hidden="true" decoding="async" draggable={false}
      onLoad={onTone ? event => {
        const tone = sampleArtworkTone(event.currentTarget);
        if (tone) onTone(tone);
      } : undefined} />}
    <img src={image.url} alt={alt} decoding="async" draggable={false} />
  </>
    : <span className="art-image-loading" aria-label={t('artLoading')} />;
}

function sampleArtworkTone(image: HTMLImageElement): string | undefined {
  const canvas = document.createElement('canvas');
  const size = 24;
  canvas.width = canvas.height = size;
  try {
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    context.drawImage(image, 0, 0, size, size);
    return artworkTone(context.getImageData(0, 0, size, size).data);
  } catch {
    return undefined;
  }
}
export function SensitiveToggle({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  const t = useT();
  return <label className="art-sensitive-toggle">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span><strong>{t('artMarkSensitive')}</strong><small>{t('artSensitiveHint')}</small></span>
  </label>;
}
export function ArtistAvatar({ person }: { person: Pick<Person, 'name' | 'avatar'> }) {
  return <span className="art-avatar">{person.avatar ? <ArtImage id={person.avatar} avatar /> : <span>{person.name.slice(0, 1).toUpperCase()}</span>}</span>;
}
export function ArtistLink({ person }: { person: Person }) {
  return <Link to={`${artPath}/gallery/${person.id}`} className="art-artist"><ArtistAvatar person={person} /><strong>{person.name}</strong></Link>;
}
export function FollowButton({ person }: { person: Person }) {
  const t = useT(); const action = useArtAction();
  return <div className="art-follow"><button type="button" className={`art-button ${person.following ? 'art-secondary' : ''}`} disabled={action.isPending} onClick={() => action.mutate({ path: `/profiles/${person.id}/follow`, body: { enabled: !person.following } })}>{t(person.following ? 'artUnfollow' : 'artFollow')}</button><ErrorMessage error={action.error} /></div>;
}
export function ErrorMessage({ error }: { error?: Error | null }) {
  return error ? <p className="art-error" role="alert">{error.message}</p> : null;
}
export function Empty({ icon = 'palette', title, hint, children }: { icon?: string; title: string; hint?: string; children?: ReactNode }) {
  return <div className="art-empty"><span className="art-empty-icon"><Icon name={icon} size={36} /></span><h2>{title}</h2>{hint && <p>{hint}</p>}{children}</div>;
}
export function Dialog({ title, onClose, children, fullscreen = false, sheet = false, open = true }: {
  title: string; onClose: () => void; children: ReactNode; fullscreen?: boolean; sheet?: boolean; open?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null); const t = useT();
  useEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [open]);
  return <dialog ref={ref} className={`art-dialog${fullscreen ? ' art-dialog-fullscreen' : sheet ? ' art-dialog-sheet' : ''}`}
    data-no-pull-refresh={fullscreen || sheet || undefined} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    {open && <BackButton onClick={onClose} />}
    <div className="art-dialog-head"><h2>{title}</h2><button type="button" className="art-icon" onClick={onClose} aria-label={t('artClose')}><Icon name="close" /></button></div>
    <div className="art-dialog-content">{children}</div>
  </dialog>;
}
export function More({ hasMore, busy, load }: { hasMore?: boolean; busy: boolean; load: () => void }) {
  const t = useT(); return hasMore ? <button type="button" className="art-button art-secondary art-more" disabled={busy} onClick={load}>{t(busy ? 'artLoading' : 'artMore')}</button> : null;
}
