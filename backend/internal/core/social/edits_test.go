package social

import (
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func TestPostEditsKeepAccessAndRejectStaleWrites(t *testing.T) {
	s, ctx := socialTestService(t)
	users := attachmentIDs(t, s, ctx, "edit-author", "edit-other")
	author, other := users[0], users[1]
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Original", Audience: "followers", image: pngBytes(t)})
	if err != nil || post.Attachment == nil || post.EditedAt != nil {
		t.Fatal(post, err)
	}
	if err := s.Follow(ctx, other, author); err != nil {
		t.Fatal(err)
	}
	_, err = s.updatePostBody(ctx, other, post.ID, "Wrong author", nil)
	requireHidden(t, err)
	if _, err := s.ToggleReaction(ctx, other, post.ID, "like"); err != nil {
		t.Fatal(err)
	}

	errs := make(chan error, 2)
	for _, text := range []string{"First edit", "Second edit"} {
		go func() {
			_, err := s.updatePostBody(ctx, author, post.ID, text, nil)
			errs <- err
		}()
	}
	a, b := <-errs, <-errs
	if a == nil {
		a, b = b, a
	}
	var conflict *httpapi.Error
	if !errors.As(a, &conflict) || conflict.Status != http.StatusConflict || b != nil {
		t.Fatalf("expected exactly one successful edit, got %v / %v", a, b)
	}
	updated, err := s.byID(ctx, post.ID, other)
	if err != nil || updated.EditedAt == nil || updated.Body == post.Body || updated.Likes != 1 || updated.Audience != post.Audience {
		t.Fatal(updated, err)
	}
	version, err := time.Parse(time.RFC3339Nano, toDTO(updated).EditedAt)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.updatePostBody(ctx, author, post.ID, "", &version); err != nil {
		t.Fatal(err)
	}
	var sealedOnly bool
	if err := s.pool.QueryRow(ctx, `SELECT body_public IS NULL AND body_sealed IS NOT NULL FROM social_posts WHERE id=$1`, post.ID).Scan(&sealedOnly); err != nil || !sealedOnly {
		t.Fatal(sealedOnly, err)
	}
	files, err := s.attachmentsFor(ctx, []int64{post.ID})
	if err != nil || files[post.ID].ID != post.Attachment.ID {
		t.Fatal(files, err)
	}
}
