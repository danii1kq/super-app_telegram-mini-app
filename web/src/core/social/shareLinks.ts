export function validShareId(id: string): boolean {
  return /^[1-9][0-9]{0,18}$/.test(id) && (id.length < 19 || id <= '9223372036854775807');
}

export function sharedDestination(payload: string): string | undefined {
  if (payload === 'activity_replies') return '/profile/activity?unread=1';
  if (/^day_forward_[A-Za-z0-9_-]{32}$/.test(payload)) return '/calendar/forward/' + payload.slice(12);
  const [source, kind, id, comment, extra] = payload.split('_');
  if (extra !== undefined || !id || !validShareId(id)) return;
  if (source === 'pulse' && kind === 'meeting' && comment === undefined) return '/apps/pulse/meetings/' + id;
  if (source === 'pulse' && kind === 'vote' && comment === undefined) return '/apps/pulse/status/' + id;
  if (source === 'day' && kind === 'event' && comment === undefined) return '/calendar?event=' + id;
  if (source === 'moderation' && kind === 'appeal' && comment === undefined) return '/profile/moderation?appeal=' + id;
  if (source !== 'feed' && source !== 'art') return;
  const post = source === 'art' ? `/apps/art/post/${id}` : `/posts/${id}`;
  if (kind === 'comment' && comment && validShareId(comment)) return `${post}?comment=${comment}`;
  if (comment !== undefined) return;
  if (kind === 'post') return post;
  if (source === 'art' && kind === 'gallery') return `/apps/art/gallery/${id}`;
  if (source === 'feed' && kind === 'profile') return `/people/${id}`;
}

export function miniAppLaunchURL(base: string, payload: string): string {
  if (!/^https:\/\/t\.me\/[A-Za-z][A-Za-z0-9_]{4,31}(?:\/[A-Za-z0-9_]{3,64})?$/.test(base)) return '';
  const key = base.slice('https://t.me/'.length).includes('/') ? 'startapp' : 'start';
  return `${base}?${key}=${encodeURIComponent(payload)}`;
}
