package social

import (
	"os"
	"path/filepath"
	"testing"
)

func applySocialMigration(t *testing.T, s *Service, name string) {
	t.Helper()
	body, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", name))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(t.Context(), string(body)); err != nil {
		t.Fatal(err)
	}
}

func TestDiscussionWatchVisibilityAndCursor(t *testing.T) {
	s, ctx := socialTestService(t)
	applySocialMigration(t, s, "000084_discussion_watches.up.sql")
	ids := attachmentIDs(t, s, ctx, "Viewer", "Author", "Commenter")
	viewer, author, commenter := ids[0], ids[1], ids[2]
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Private discussion", Audience: "followers"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Follow(ctx, viewer, author); err != nil {
		t.Fatal(err)
	}
	if err := s.Follow(ctx, commenter, author); err != nil {
		t.Fatal(err)
	}
	reply := func(who int64) int64 {
		t.Helper()
		c, err := s.CreateComment(ctx, who, post.ID, NewComment{Body: "Reply"})
		if err != nil {
			t.Fatal(err)
		}
		return c.ID
	}
	assertUnread := func(want int64) {
		t.Helper()
		items, err := s.listDiscussions(ctx, viewer, 0, true)
		if want == 0 {
			if err != nil || len(items) != 0 {
				t.Fatalf("wanted no unread: %+v %v", items, err)
			}
		} else if err != nil || len(items) != 1 || items[0].First != want || items[0].Excerpt != "" {
			t.Fatalf("wanted %d and no private text: %+v %v", want, items, err)
		}
	}
	reply(author)
	if err := s.beginWatch(ctx, viewer, post.ID); err != nil {
		t.Fatal(err)
	}
	assertUnread(0)
	reply(viewer)
	first := reply(commenter)
	second := reply(author)
	if err := s.beginWatch(ctx, viewer, post.ID); err != nil {
		t.Fatal(err)
	}
	assertUnread(first)
	if err := s.markDiscussion(ctx, viewer, post.ID, first); err != nil {
		t.Fatal(err)
	}
	assertUnread(second)
	if err := s.DeleteComment(ctx, author, second); err != nil {
		t.Fatal(err)
	}
	assertUnread(0)
	last := reply(commenter)
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id,blocked_id) VALUES($1,$2)`, commenter, viewer); err != nil {
		t.Fatal(err)
	}
	assertUnread(0)
	requireHidden(t, s.markDiscussion(ctx, viewer, post.ID, last))
	if _, err := s.pool.Exec(ctx, `DELETE FROM social_follows WHERE follower_id=$1 AND author_id=$2`, viewer, author); err != nil {
		t.Fatal(err)
	}
	items, err := s.listDiscussions(ctx, viewer, 0, false)
	if err != nil || len(items) != 0 {
		t.Fatalf("revoked discussion: %+v %v", items, err)
	}
}
