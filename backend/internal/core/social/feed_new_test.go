package social

import "testing"

func TestFeedWindowAndNewCount(t *testing.T) {
	s, ctx := socialTestService(t)
	users := attachmentIDs(t, s, ctx, "Viewer", "Friend", "Other")
	viewer, friend, other := users[0], users[1], users[2]
	post := func(who int64, audience string) int64 {
		t.Helper()
		p, err := s.CreatePost(ctx, who, NewPost{Body: "Test post", Audience: audience})
		if err != nil {
			t.Fatal(err)
		}
		return p.ID
	}
	base := post(friend, "public")
	post(friend, "public")
	post(other, "public")
	post(other, "followers")
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_friends (user_low,user_high) VALUES ($1,$2)`, viewer, friend); err != nil {
		t.Fatal(err)
	}
	for mode, expected := range map[string]int{"": 2, "friends": 1} {
		got, err := s.countNewPosts(ctx, viewer, base, mode)
		if err != nil || got != expected {
			t.Fatalf("%q: got %d, %v", mode, got, err)
		}
	}
	items, err := s.postsThrough(ctx, viewer, 0, 0, 20, "", "", &base)
	if err != nil || len(items) != 1 || items[0].ID != base {
		t.Fatalf("anchored feed: %+v, %v", items, err)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks (blocker_id,blocked_id) VALUES ($1,$2)`, friend, viewer); err != nil {
		t.Fatal(err)
	}
	if got, err := s.countNewPosts(ctx, viewer, base, "friends"); err != nil || got != 0 {
		t.Fatalf("blocked friend counted: %d, %v", got, err)
	}
}
