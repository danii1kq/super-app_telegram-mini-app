package social

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestFeedSearchUsesPublicVisiblePostsAndFeedMode(t *testing.T) {
	s, ctx := socialTestService(t)
	migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", "000065_feed_search.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		// The test schema may share a database that already has pg_trgm installed.
		if _, err := tx.Exec(ctx, `SELECT set_config('search_path', concat_ws(', ', quote_ident(current_schema()),
			(SELECT quote_ident(n.nspname) FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='pg_trgm')), true)`); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, string(migration))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	users := attachmentIDs(t, s, ctx, "Viewer", "Сәуле", "Blocked", "Deleted author")
	viewer, author, blocked, deleted := users[0], users[1], users[2], users[3]
	create := func(id int64, body, audience string) int64 {
		t.Helper()
		post, err := s.CreatePost(ctx, id, NewPost{Body: body, Audience: audience})
		if err != nil {
			t.Fatal(err)
		}
		return post.ID
	}
	first := create(author, "Скидка ABC%_\\", "public")
	newest := create(author, "СКИДКА ABCx", "public")
	create(author, "скидка", "followers")
	hidden := create(author, "скидка", "public")
	create(blocked, "скидка", "public")
	removed := create(deleted, "скидка", "public")
	if _, err := s.pool.Exec(ctx, `UPDATE social_posts SET hidden_at=now() WHERE id=$1`, hidden); err != nil {
		t.Fatal(err)
	}
	if err := s.DeletePost(ctx, deleted, removed); err != nil {
		t.Fatal(err)
	}
	if err := s.Follow(ctx, viewer, author); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks (blocker_id, blocked_id) VALUES ($1,$2)`, blocked, viewer); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_friends (user_low,user_high) VALUES ($1,$2)`, viewer, author); err != nil {
		t.Fatal(err)
	}
	if err := s.savePost(ctx, viewer, first); err != nil {
		t.Fatal(err)
	}
	for _, check := range []struct {
		query, mode   string
		before, first int64
		limit, count  int
	}{
		{" скидка ", "", 0, newest, 1, 1},
		{"скидка", "", newest, first, 20, 1},
		{"СӘУЛЕ", "friends", 0, newest, 20, 2},
		{"Сәуле", "saved", 0, first, 20, 1},
		{`abc%_\`, "", 0, first, 20, 1},
	} {
		pattern, err := feedSearchPattern(check.query)
		if err != nil {
			t.Fatal(err)
		}
		posts, err := s.posts(ctx, viewer, 0, check.before, check.limit, check.mode, pattern)
		if err != nil || len(posts) != check.count || posts[0].ID != check.first {
			t.Fatalf("%+v: got %v, %v", check, posts, err)
		}
	}
	if _, err := feedSearchPattern("ab%%"); err == nil {
		t.Fatal("accepted a query without three consecutive search characters")
	}
}
