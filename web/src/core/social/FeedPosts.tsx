import { Component, createRef } from 'react';
import { firstVisiblePost } from '@/app/tabMemory';
import { PostCard } from './PostCard';
import type { Post } from './api';

type Props = { posts: Post[]; through?: string };
type Anchor = ReturnType<typeof firstVisiblePost>;

export class FeedPosts extends Component<Props> {
  private content = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: Props): Anchor {
    if (previous.posts === this.props.posts || this.props.through === undefined ||
        previous.through !== this.props.through || window.scrollY === 0 || !this.content.current) return;
    return firstVisiblePost(this.content.current);
  }

  componentDidUpdate(_previous: Props, _state: unknown, anchor?: Anchor) {
    if (!anchor) return;
    const card = this.content.current?.querySelector(`[data-feed-post="${CSS.escape(anchor.id)}"]`);
    if (card) window.scrollBy({ top: card.getBoundingClientRect().top - anchor.offset, behavior: 'instant' });
  }

  render() {
    return <div ref={this.content} className="contents">
      {this.props.posts.map(post => <PostCard key={post.id} post={post} />)}
    </div>;
  }
}
