package social

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestPinnedCommentsVisibilityAndConcurrentReplacement(t *testing.T) {
	s, ctx := socialTestService(t)
	migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", "000086_pinned_comments.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, string(migration)); err != nil {
		t.Fatal(err)
	}
	users := attachmentIDs(t, s, ctx, "Author", "Writer", "Reader")
	author, writer, reader := users[0], users[1], users[2]
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	post, err := s.CreatePost(ctx, author, NewPost{Audience: "followers", Body: "Post"})
	must(err)
	other, err := s.CreatePost(ctx, author, NewPost{Audience: "public", Body: "Other post"})
	must(err)
	must(s.Follow(ctx, reader, author))
	must(s.Follow(ctx, writer, author))
	comment := func(postID, parent int64) int64 {
		t.Helper()
		row, err := s.CreateComment(ctx, writer, postID, NewComment{Body: "Private reply", ReplyToID: parent})
		must(err)
		return row.ID
	}
	first, second := comment(post.ID, 0), comment(post.ID, 0)
	nested, unrelated := comment(post.ID, first), comment(other.ID, 0)
	requireHidden(t, s.setPinnedComment(ctx, reader, post.ID, first))
	requireHidden(t, s.setPinnedComment(ctx, author, post.ID, nested))
	requireHidden(t, s.setPinnedComment(ctx, author, post.ID, unrelated))
	must(s.setPinnedComment(ctx, author, post.ID, first))
	must(s.setPinnedComment(ctx, author, post.ID, first))
	var wg sync.WaitGroup
	replacements := make(chan error, 2)
	for _, id := range []int64{first, second} {
		wg.Go(func() { replacements <- s.setPinnedComment(ctx, author, post.ID, id) })
	}
	wg.Wait()
	close(replacements)
	for err := range replacements {
		must(err)
	}
	assertPin := func(viewer int64, want string) {
		t.Helper()
		value, err := s.pinnedComment(ctx, viewer, post.ID)
		must(err)
		if want == "" && value != nil || want != "" && (value == nil || value.ID != want || value.Body != "Private reply") {
			t.Fatalf("pin: %+v; wanted %s", value, want)
		}
	}
	var count int
	must(s.pool.QueryRow(ctx, `SELECT count(*) FROM social_comments WHERE post_id=$1 AND pinned`, post.ID).Scan(&count))
	if count != 1 {
		t.Fatalf("expected one pin, got %d", count)
	}
	must(s.setPinnedComment(ctx, author, post.ID, second))
	assertPin(reader, itoa(second))
	_, err = s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id, blocked_id) VALUES($1,$2)`, writer, reader)
	must(err)
	assertPin(reader, "")
	assertPin(author, itoa(second))
	_, err = s.pool.Exec(ctx, `UPDATE social_comments SET hidden_at=now() WHERE id=$1`, second)
	must(err)
	assertPin(author, "")
	must(s.setPinnedComment(ctx, author, post.ID, first))
	_, err = s.pool.Exec(ctx, `DELETE FROM social_follows WHERE follower_id=$1 AND author_id=$2`, writer, author)
	must(err)
	assertPin(writer, "")
	must(s.DeleteComment(ctx, writer, first))
	assertPin(author, "")
	must(s.setPinnedComment(ctx, author, post.ID, 0))
	must(s.setPinnedComment(ctx, author, post.ID, 0))
}
