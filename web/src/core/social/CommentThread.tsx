import { useT } from '@/shared/i18n';
import { Discussion } from './Discussion';

export function CommentThread({ postId, enabled }: { postId: string; enabled: boolean }) {
  const t = useT();
  return <section id={`comments-${postId}`} aria-label={t('commentsTitle')} className="mt-3 scroll-mt-20 border-t border-line pt-3">
    <h2 className="pb-3 text-body-strong text-ink">{t('commentsTitle')}</h2>
    <Discussion source="feed" postId={postId} enabled={enabled} />
  </section>;
}
