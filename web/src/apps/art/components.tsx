import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { apiBlob } from '@/shared/api/client';
import { Icon } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import { useArtAction } from './api';
import { artPath, type Person } from './model';

export function ArtImage({ id, alt = '', className = '', source = 'media', spoiler }: { id?: string; alt?: string; className?: string; source?: 'media' | 'contest-files'; spoiler?: 'tap' | 'badge' }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const t = useT();
  useEffect(() => {
    if (!ref.current) return;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const observer = new IntersectionObserver(entries => setNear(!!entries[0]?.isIntersecting), { rootMargin: '350px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setUrl('');
    setFailed(false);
    if (!near || !id) return;
    const request = new AbortController();
    let objectUrl = '';
    apiBlob(`/art/${source}/${id}`, request.signal).then(blob => {
      if (request.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => {
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, near, source]);
  return <span ref={ref} className={`art-image ${className}${spoiler ? ' art-image-spoiler' : ''}`}>
    {url ? <img src={url} alt={spoiler ? '' : alt} draggable={false} /> : failed ? <span role="img" title={t('artImageError')} aria-label={t('artImageError')}><Icon name="image" /></span> : id ? <span className="art-image-loading" aria-label={t('artLoading')} /> : null}
    {spoiler && <span className="art-spoiler-label">NSFW{spoiler === 'tap' && <small>{t('artRevealSensitive')}</small>}</span>}
  </span>;
}
export function SensitiveToggle({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  const t = useT();
  return <label className="art-sensitive-toggle">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span><strong>{t('artMarkSensitive')}</strong><small>{t('artSensitiveHint')}</small></span>
  </label>;
}
export function ArtistAvatar({ person }: { person: Pick<Person, 'name' | 'avatar'> }) {
  return <span className="art-avatar">{person.avatar ? <ArtImage id={person.avatar} /> : <span>{person.name.slice(0, 1).toUpperCase()}</span>}</span>;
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
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null); const t = useT();
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className={`art-dialog ${wide ? 'art-dialog-wide' : ''}`} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="art-dialog-head"><h2>{title}</h2><button type="button" className="art-icon" onClick={onClose} aria-label={t('artClose')}><Icon name="close" /></button></div>
    <div className="art-dialog-content">{children}</div>
  </dialog>;
}
export function More({ hasMore, busy, load }: { hasMore?: boolean; busy: boolean; load: () => void }) {
  const t = useT(); return hasMore ? <button type="button" className="art-button art-secondary art-more" disabled={busy} onClick={load}>{t(busy ? 'artLoading' : 'artMore')}</button> : null;
}
