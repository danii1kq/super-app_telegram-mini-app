package social

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCommentSearchVisibilityAndPagination(t *testing.T) {
	s, ctx := socialTestService(t)
	applyCommentSearchIndexes(t, ctx, s)
	ids := attachmentIDs(t, s, ctx, "Viewer", "Author", "Other", "Blocked", "Blocker", "Hidden post author")
	viewer, author, other, blocked, blocker, hiddenAuthor := ids[0], ids[1], ids[2], ids[3], ids[4], ids[5]
	post := func(who int64, audience string) int64 {
		t.Helper()
		p, err := s.CreatePost(ctx, who, NewPost{Body: "Post", Audience: audience})
		if err != nil {
			t.Fatal(err)
		}
		return p.ID
	}
	comment := func(who, parent int64, body string) int64 {
		t.Helper()
		c, err := s.CreateComment(ctx, who, parent, NewComment{Body: body})
		if err != nil {
			t.Fatal(err)
		}
		return c.ID
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := s.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	search := func(query, mode string, before int64) []commentHit {
		t.Helper()
		pattern, err := feedSearchPattern(query)
		if err != nil {
			t.Fatal(err)
		}
		hits, err := s.findComments(ctx, viewer, before, mode, query, pattern)
		if err != nil {
			t.Fatal(err)
		}
		return hits
	}

	first, second := post(author, "public"), post(other, "public")
	hiddenPost := post(author, "public")
	blockedPost := post(blocker, "public")
	inactivePost := post(hiddenAuthor, "public")
	privatePost := post(author, "followers")
	oldest := comment(other, first, strings.Repeat("😺", 64)+"ҚАЗАҚ скидка ABC%_"+strings.Repeat("я", 60))
	otherHit := comment(author, second, "Қазақ скидка ABCxy")
	for range 20 {
		comment(other, first, "Қазақ скидка")
	}
	comment(author, privatePost, "Қазақ скидка")
	comment(blocked, first, "Қазақ скидка")
	comment(blocker, first, "Қазақ скидка")
	comment(author, blockedPost, "Қазақ скидка")
	comment(author, hiddenPost, "Қазақ скидка")
	comment(author, inactivePost, "Қазақ скидка")
	hidden := comment(other, first, "Қазақ скидка")
	deleted := comment(other, first, "Қазақ скидка")
	exec(`UPDATE social_comments SET hidden_at=now() WHERE id=$1`, hidden)
	if err := s.DeleteComment(ctx, other, deleted); err != nil {
		t.Fatal(err)
	}
	exec(`UPDATE social_posts SET hidden_at=now() WHERE id=$1`, hiddenPost)
	exec(`UPDATE users SET status='deleted' WHERE id=$1`, hiddenAuthor)
	exec(`INSERT INTO social_blocks (blocker_id, blocked_id) VALUES ($1,$2),($3,$1)`, viewer, blocked, blocker)
	exec(`INSERT INTO social_friends (user_low,user_high) VALUES ($1,$2)`, viewer, author)
	if err := s.savePost(ctx, viewer, second); err != nil {
		t.Fatal(err)
	}
	hits := search("қазақ", "", 0)
	if len(hits) != 21 || hits[20].ID != otherHit {
		t.Fatalf("visible first page: %+v", hits)
	}
	hits = search("скидка", "", hits[19].ID)
	if len(hits) != 2 || hits[0].ID != otherHit || hits[1].ID != oldest {
		t.Fatalf("second page: %+v", hits)
	}
	if hits := search("скидка", "friends", 0); len(hits) != 21 || hits[20].ID != oldest {
		t.Fatalf("friends should filter by post author: %+v", hits)
	}
	if hits := search("скидка", "saved", 0); len(hits) != 1 || hits[0].ID != otherHit {
		t.Fatalf("saved should filter by post: %+v", hits)
	}
	hits = search("abc%_", "", 0)
	if len(hits) != 1 || hits[0].ID != oldest || hits[0].Snippet.Match != "ABC%_" ||
		!strings.HasPrefix(hits[0].Snippet.Before, "…") || !strings.HasSuffix(hits[0].Snippet.After, "…") {
		t.Fatalf("literal search and snippet: %+v", hits)
	}
}

func applyCommentSearchIndexes(t *testing.T, ctx context.Context, s *Service) {
	t.Helper()
	for _, file := range []string{"000065_feed_search.up.sql", "000082_comment_search.up.sql"} {
		sql, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", file))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.pool.Exec(ctx, string(sql)); err != nil {
			t.Fatal(err)
		}
	}
}

func TestCommentSearchPlan(t *testing.T) {
	if os.Getenv("SRUNAL_SEARCH_EXPLAIN") != "1" {
		t.Skip("set SRUNAL_SEARCH_EXPLAIN=1 to profile the 100,000-comment fixture")
	}
	s, ctx := socialTestService(t)
	applyCommentSearchIndexes(t, ctx, s)
	users := attachmentIDs(t, s, ctx, "Viewer", "Author")
	post, err := s.CreatePost(ctx, users[1], NewPost{Body: "Search fixture", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.pool.Exec(ctx, `INSERT INTO social_comments (post_id, author_id, body_public)
	  SELECT $1, $2, CASE WHEN i=50001 THEN 'rare phrase' WHEN i%4=0 THEN 'common phrase'
	                      ELSE 'example discussion' END FROM generate_series(1, 100000) AS g(i)`, post.ID, users[1])
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `ANALYZE social_comments, social_posts, users`); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"common phrase", "rare phrase"} {
		pattern, err := feedSearchPattern(query)
		if err != nil {
			t.Fatal(err)
		}
		rows, err := s.pool.Query(ctx, `EXPLAIN (ANALYZE, BUFFERS) `+commentSearchSQL,
			users[0], int64(0), "", pattern, query, commentSearchPageSize+1)
		if err != nil {
			t.Fatal(err)
		}
		var plan []string
		for rows.Next() {
			var line string
			if err := rows.Scan(&line); err != nil {
				rows.Close()
				t.Fatal(err)
			}
			plan = append(plan, line)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		t.Logf("%s:\n%s", query, strings.Join(plan, "\n"))
		if query == "rare phrase" && !strings.Contains(strings.Join(plan, "\n"), "social_comments_public_body_trgm_idx") {
			t.Fatal("the rare matching phrase did not use the comment trigram index")
		}
	}
}
