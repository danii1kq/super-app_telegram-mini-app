import { useSession } from '@/app/session';
import { Discussion } from '@/core/social/Discussion';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { ArtistLink } from './components';
import type { Post } from './model';

export function ArtComments({ post }: { post: Post }) {
  const t = useT();
  const { me } = useSession();
  return <section id="art-comments" className="art-comments-panel" aria-labelledby="art-comments-title">
    <h2 id="art-comments-title"><span><Icon name="chat_bubble" size={19} /></span>{t('artComments')}</h2>
    {post.feedback_question && <section className="art-feedback-question">
      <h3>{t('artWantsFeedback')}</h3>
      <p>{post.feedback_question}</p>
    </section>}
    <Discussion source="art" postId={post.id}
      canDelete={authorId => authorId === me?.id || post.author.id === me?.id}
      renderAuthor={author => <ArtistLink person={{ ...author, avatar: author.avatar ?? '', following: false }} />} />
  </section>;
}
