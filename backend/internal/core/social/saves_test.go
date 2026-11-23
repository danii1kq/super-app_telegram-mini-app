package social

import "testing"

func TestSavedFeedUsesViewerAndPostVisibility(t *testing.T) {
	s, ctx := socialTestService(t)
	users := attachmentIDs(t, s, ctx, "save-author", "save-viewer", "save-other")
	author, viewer, other := users[0], users[1], users[2]
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Saved", Audience: "followers"})
	if err != nil {
		t.Fatal(err)
	}
	requireHidden(t, s.savePost(ctx, viewer, post.ID))
	if err = s.Follow(ctx, viewer, author); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err = s.savePost(ctx, viewer, post.ID); err != nil {
			t.Fatal(err)
		}
	}
	for _, check := range []struct {
		viewer int64
		want   int
	}{{viewer, 1}, {other, 0}, {author, 0}} {
		items, err := s.posts(ctx, check.viewer, 0, 0, 20, "saved", "")
		if err != nil || len(items) != check.want || (check.want == 1 && !items[0].Saved) {
			t.Fatalf("viewer %d: got %v, error %v", check.viewer, items, err)
		}
	}
	if err = s.Unfollow(ctx, viewer, author); err != nil {
		t.Fatal(err)
	}
	items, err := s.posts(ctx, viewer, 0, 0, 20, "saved", "")
	if err != nil || len(items) != 0 {
		t.Fatal(items, err)
	}
}
