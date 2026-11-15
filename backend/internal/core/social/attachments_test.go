package social

import (
	"bytes"
	"os"
	"path/filepath"
	"strconv"
	"context"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"
)

// TestAttachmentRealFormatsAreAccepted checks that a real JPEG, PNG and GIF are
// stored with the format decoded from the bytes.
func TestAttachmentRealFormatsAreAccepted(t *testing.T) {
	s, ctx := attachmentTestService(t)
	author := attachmentUser(t, s, ctx, "author")
	post, err := s.CreatePost(ctx, author, NewPost{Body: "С фото", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}

	for index, sample := range []struct {
		content []byte
		mime    string
		kind    string
	}{
		{jpegBytes(t), "image/jpeg", "image"},
		{pngBytes(t), "image/png", "image"},
		{gifBytes(t), "image/gif", "gif"},
	} {
		// One attachment per post, so each format gets its own post.
		target, err := s.CreatePost(ctx, author, NewPost{Body: "Формат " + strconv.Itoa(index), Audience: "public"})
		if err != nil {
			t.Fatal(err)
		}
		attachment, err := s.AddAttachment(ctx, author, target.ID, 0, sample.content)
		if err != nil {
			t.Fatalf("%s: %v", sample.mime, err)
		}
		if attachment.Mime != sample.mime || attachment.Kind != sample.kind {
			t.Fatalf("got %s/%s, want %s/%s", attachment.Mime, attachment.Kind, sample.mime, sample.kind)
		}
		if attachment.Width != 2 || attachment.Height != 2 {
			t.Fatalf("size %dx%d", attachment.Width, attachment.Height)
		}
		// One attachment per post: the second insert conflicts.
		if _, err := s.AddAttachment(ctx, author, target.ID, 0, sample.content); err == nil {
			t.Fatal("a second attachment was accepted")
		}
	}
	_ = post
}

// TestAttachmentFakeMimeIsRefused covers a file that claims to be an image but
// is not one: the header decode decides, not the declared type.
func TestAttachmentFakeMimeIsRefused(t *testing.T) {
	s, ctx := attachmentTestService(t)
	author := attachmentUser(t, s, ctx, "author")
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Подделка", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddAttachment(ctx, author, post.ID, 0, []byte("not an image at all")); err == nil {
		t.Fatal("a non-image was accepted")
	}
	if _, err := s.AddAttachment(ctx, author, post.ID, 0, nil); err == nil {
		t.Fatal("an empty file was accepted")
	}
}

// TestAttachmentVisibilityFollowsThePost checks that a stranger cannot read an
// attachment of a restricted post, and that a deleted post closes it.
func TestAttachmentVisibilityFollowsThePost(t *testing.T) {
	s, ctx := attachmentTestService(t)
	ids := attachmentIDs(t, s, ctx, "author", "follower", "stranger")
	author, follower, stranger := ids[0], ids[1], ids[2]
	if err := s.Follow(ctx, follower, author); err != nil {
		t.Fatal(err)
	}
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Для подписчиков", Audience: "followers"})
	if err != nil {
		t.Fatal(err)
	}
	attachment, err := s.AddAttachment(ctx, author, post.ID, 0, pngBytes(t))
	if err != nil {
		t.Fatal(err)
	}

	if _, content, err := s.OpenAttachment(ctx, follower, attachment.ID); err != nil || len(content) == 0 {
		t.Fatalf("follower read: %v", err)
	}
	if _, _, err := s.OpenAttachment(ctx, stranger, attachment.ID); err == nil {
		t.Fatal("stranger read a restricted attachment")
	}
	if err := s.DeletePost(ctx, author, post.ID); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.OpenAttachment(ctx, follower, attachment.ID); err == nil {
		t.Fatal("attachment survived the deleted post")
	}
}

// TestAttachmentOnlyAuthorUploads checks the ownership rule.
func TestAttachmentOnlyAuthorUploads(t *testing.T) {
	s, ctx := attachmentTestService(t)
	ids := attachmentIDs(t, s, ctx, "author", "stranger")
	author, stranger := ids[0], ids[1]
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Чужая", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddAttachment(ctx, stranger, post.ID, 0, pngBytes(t)); err == nil {
		t.Fatal("a stranger attached a file to someone else's post")
	}
}

// TestAttachmentQuota checks the per-person limit.
//
// The row limit is 20 MiB and the quota is 100 MiB, so the quota is reached with
// five rows. The check lives in the service, inside the transaction.
func TestAttachmentQuota(t *testing.T) {
	s, ctx := attachmentTestService(t)
	author := attachmentUser(t, s, ctx, "author")

	// Five posts with a 20 MiB attachment each fill the quota exactly.
	for index := 0; index < 5; index++ {
		target, err := s.CreatePost(ctx, author, NewPost{Body: "Квота " + strconv.Itoa(index), Audience: "public"})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.pool.Exec(ctx,
			`INSERT INTO social_attachments (post_id, uploader_id, kind, mime, width, height, size_bytes, content_sealed, key_id)
			 VALUES ($1, $2, 'image', 'image/png', 1, 1, $3, ''::bytea, 'test')`, target.ID, author, maxAttachmentBytes,
		); err != nil {
			t.Fatalf("filler %d: %v", index, err)
		}
	}

	second, err := s.CreatePost(ctx, author, NewPost{Body: "Лишняя", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddAttachment(ctx, author, second.ID, 0, pngBytes(t)); err == nil {
		t.Fatal("the quota was exceeded")
	}
}

func jpegBytes(t *testing.T) []byte {
	t.Helper()
	var buffer bytes.Buffer
	if err := jpeg.Encode(&buffer, sampleImage(), nil); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func pngBytes(t *testing.T) []byte {
	t.Helper()
	var buffer bytes.Buffer
	if err := png.Encode(&buffer, sampleImage()); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func gifBytes(t *testing.T) []byte {
	t.Helper()
	var buffer bytes.Buffer
	if err := gif.Encode(&buffer, sampleImage(), nil); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func sampleImage() image.Image {
	picture := image.NewRGBA(image.Rect(0, 0, 2, 2))
	picture.Set(0, 0, color.RGBA{R: 255, A: 255})
	picture.Set(1, 1, color.RGBA{B: 255, A: 255})
	return picture
}

func attachmentUser(t *testing.T, s *Service, ctx context.Context, name string) int64 {
	t.Helper()
	var id int64
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO users (telegram_id_lookup, telegram_id_sealed, key_id, public_name)
		 VALUES ($1, ''::bytea, 'test', $2) RETURNING id`, name, name,
	).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func attachmentIDs(t *testing.T, s *Service, ctx context.Context, names ...string) []int64 {
	t.Helper()
	out := make([]int64, 0, len(names))
	for _, name := range names {
		out = append(out, attachmentUser(t, s, ctx, name))
	}
	return out
}

// attachmentTestService builds an isolated schema with the attachment table.
func attachmentTestService(t *testing.T) (*Service, context.Context) {
	t.Helper()
	service, ctx := friendTestService(t)
	migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", "000037_feed_attachments.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.pool.Exec(ctx, string(migration)); err != nil {
		t.Fatalf("attachments migration: %v", err)
	}
	return service, ctx
}


