package social

import (
	"strings"
	"testing"
)

func TestCollectionSavedItemsRequireBookmarkAndCurrentAccess(t *testing.T) {
	s, ctx := socialTestService(t)
	ids := attachmentIDs(t, s, ctx, "Reader", "Writer", "Other")
	reader, writer, other := ids[0], ids[1], ids[2]
	private, err := s.CreatePost(ctx, writer, NewPost{Body: strings.Repeat("я", 200), Audience: "followers"})
	if err != nil {
		t.Fatal(err)
	}
	public, err := s.CreatePost(ctx, writer, NewPost{Body: "Visible but saved by another user", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Follow(ctx, reader, writer); err != nil {
		t.Fatal(err)
	}
	if err := s.savePost(ctx, reader, private.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.savePost(ctx, other, public.ID); err != nil {
		t.Fatal(err)
	}
	requested := []int64{public.ID, private.ID}
	items, err := s.savedItems(ctx, reader, requested)
	if err != nil || len(items) != 1 || items[0].Author != "Writer" || items[0].Title != strings.Repeat("я", 140) {
		t.Fatalf("unexpected visible saved items: %v, %v", items, err)
	}
	if err := s.Unfollow(ctx, reader, writer); err != nil {
		t.Fatal(err)
	}
	items, err = s.savedItems(ctx, reader, requested)
	if err != nil || len(items) != 0 {
		t.Fatalf("old access leaked into collections: %v, %v", items, err)
	}
}
