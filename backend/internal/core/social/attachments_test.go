package social

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/secure"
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
		// A still photo is re-encoded to JPEG by the server; a GIF keeps its type.
		wantMime := "image/jpeg"
		if sample.kind == "gif" {
			wantMime = sample.mime
		}
		if attachment.Mime != wantMime || attachment.Kind != sample.kind {
			t.Fatalf("got %s/%s, want %s/%s", attachment.Mime, attachment.Kind, wantMime, sample.kind)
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

func TestAttachmentAccessHeadMatchesGet(t *testing.T) {
	s, ctx := socialTestService(t)
	ids := attachmentIDs(t, s, ctx, "Author", "Reader", "Stranger")
	author, reader, stranger := ids[0], ids[1], ids[2]
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := s.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range ids {
		exec(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')`,
			id, secure.TokenHash("media-test-"+itoa(id)))
	}
	mux := http.NewServeMux()
	NewHandler(s, auth.NewService(s.pool, nil, s.content, time.Hour)).Register(mux)
	request := func(method, path string, viewer int64, status int) {
		t.Helper()
		req := httptest.NewRequest(method, path, nil)
		if viewer != 0 {
			req.Header.Set("Authorization", "Bearer media-test-"+itoa(viewer))
		}
		res := httptest.NewRecorder()
		mux.ServeHTTP(res, req)
		if res.Code != status || res.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatalf("%s %s for %d: %d %s", method, path, viewer, res.Code, res.Body.String())
		}
		if status == http.StatusNoContent && res.Body.Len() != 0 {
			t.Fatal("access check returned content")
		}
	}
	create := func(audience string, community *int64) (Post, string) {
		t.Helper()
		post, err := s.CreatePost(ctx, author, NewPost{Body: "Photo", Audience: audience, Community: community})
		if err != nil {
			t.Fatal(err)
		}
		attachment, err := s.AddAttachment(ctx, author, post.ID, 0, pngBytes(t))
		if err != nil {
			t.Fatal(err)
		}
		return post, "/api/v1/attachments/" + itoa(attachment.ID)
	}
	check := func(path string, viewer int64, allowed bool) {
		t.Helper()
		head, get := http.StatusNotFound, http.StatusNotFound
		if allowed {
			head, get = http.StatusNoContent, http.StatusOK
		}
		request(http.MethodHead, path, viewer, head)
		request(http.MethodGet, path, viewer, get)
	}

	post, public := create("public", nil)
	_, restricted := create("followers", nil)
	request(http.MethodHead, public, 0, http.StatusUnauthorized)
	check(public, reader, true)
	check(restricted, author, true)
	check(restricted, stranger, false)
	if err := s.Follow(ctx, reader, author); err != nil {
		t.Fatal(err)
	}
	check(restricted, reader, true)
	for _, pair := range [][2]int64{{reader, author}, {author, reader}} {
		exec(`INSERT INTO social_blocks(blocker_id,blocked_id) VALUES ($1,$2)`, pair[0], pair[1])
		check(public, reader, false)
		check(restricted, reader, false)
		exec(`DELETE FROM social_blocks WHERE blocker_id=$1 AND blocked_id=$2`, pair[0], pair[1])
	}
	var group int64
	if err := s.pool.QueryRow(ctx, `INSERT INTO social_communities (owner_id,name_sealed,key_id)
		VALUES ($1,''::bytea,'test') RETURNING id`, author).Scan(&group); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO social_members(community_id,user_id) VALUES ($1,$2),($1,$3)`, group, author, reader)
	_, closed := create("community", &group)
	check(closed, reader, true)
	check(closed, stranger, false)
	exec(`UPDATE social_members SET state='left' WHERE community_id=$1 AND user_id=$2`, group, reader)
	check(closed, reader, false)
	for _, status := range []string{"blocked", "deleted"} {
		exec(`UPDATE users SET status=$1 WHERE id=$2`, status, author)
		check(public, reader, false)
		request(http.MethodGet, "/api/v1/posts/"+itoa(post.ID), reader, http.StatusNotFound)
	}
	exec(`UPDATE users SET status='active' WHERE id=$1`, author)
	check(public, reader, true)
	exec(`UPDATE social_posts SET hidden_at=now() WHERE id=$1`, post.ID)
	check(public, reader, false)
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
	if _, err := s.CreatePost(ctx, author, NewPost{Body: "Rollback", Audience: "public", image: pngBytes(t), requestKey: "attempt"}); err == nil {
		t.Fatal("published despite the attachment quota")
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM social_posts WHERE request_key='attempt'`).Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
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
	for _, name := range []string{"000037_feed_attachments.up.sql", "000061_post_request_keys.up.sql", "000046_art.up.sql", "000062_post_shares.up.sql", "000063_feed_saves.up.sql", "000064_feed_post_edits.up.sql"} {
		migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", name))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := service.pool.Exec(ctx, string(migration)); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	return service, ctx
}

// TestAttachmentPhotoIsCompressed proves the server shrinks a large photo before
// storing it: the stored bytes are smaller than the original, the long edge is
// inside the feed budget, and the format is JPEG.
func TestAttachmentPhotoIsCompressed(t *testing.T) {
	s, ctx := attachmentTestService(t)
	author := attachmentUser(t, s, ctx, "author")
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Большое фото", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}

	// A 3000x2000 photo with noise: a flat colour would compress to nothing and
	// hide whether the downscale actually happened.
	big := image.NewRGBA(image.Rect(0, 0, 3000, 2000))
	for y := 0; y < 2000; y += 3 {
		for x := 0; x < 3000; x += 3 {
			big.Set(x, y, color.RGBA{R: uint8(x % 251), G: uint8(y % 241), B: uint8((x + y) % 239), A: 255})
		}
	}
	var buffer bytes.Buffer
	if err := jpeg.Encode(&buffer, big, &jpeg.Options{Quality: 95}); err != nil {
		t.Fatal(err)
	}
	original := buffer.Bytes()

	attachment, err := s.AddAttachment(ctx, author, post.ID, 0, original)
	if err != nil {
		t.Fatalf("add: %v", err)
	}
	if attachment.Mime != "image/jpeg" {
		t.Fatalf("stored mime %q", attachment.Mime)
	}
	if attachment.Width > 2560 || attachment.Height > 2560 {
		t.Fatalf("long edge not bounded: %dx%d", attachment.Width, attachment.Height)
	}
	if attachment.Size >= int64(len(original)) {
		t.Fatalf("stored %d bytes, original %d: not compressed", attachment.Size, len(original))
	}

	// The bytes that come back are the compressed ones, not the original.
	_, stored, err := s.OpenAttachment(ctx, author, attachment.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(stored) != int(attachment.Size) {
		t.Fatalf("stored size %d, metadata says %d", len(stored), attachment.Size)
	}
	if bytes.Equal(stored, original) {
		t.Fatal("the original was stored unchanged")
	}
}

// TestAttachmentGifKeepsAnimation proves a GIF is stored as a GIF, not turned
// into a still JPEG.
func TestAttachmentGifKeepsAnimation(t *testing.T) {
	s, ctx := attachmentTestService(t)
	author := attachmentUser(t, s, ctx, "author")
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Гифка", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}

	// Two frames, so a still re-encode would be visible.
	first := image.NewPaletted(image.Rect(0, 0, 20, 20), color.Palette{color.Black, color.White})
	second := image.NewPaletted(image.Rect(0, 0, 20, 20), color.Palette{color.Black, color.White})
	for i := range second.Pix {
		second.Pix[i] = 1
	}
	var buffer bytes.Buffer
	if err := gif.EncodeAll(&buffer, &gif.GIF{
		Image: []*image.Paletted{first, second},
		Delay: []int{10, 10},
	}); err != nil {
		t.Fatal(err)
	}
	original := buffer.Bytes()

	attachment, err := s.AddAttachment(ctx, author, post.ID, 0, original)
	if err != nil {
		t.Fatalf("add: %v", err)
	}
	if attachment.Kind != "gif" || attachment.Mime != "image/gif" {
		t.Fatalf("kind %q mime %q", attachment.Kind, attachment.Mime)
	}
	_, stored, err := s.OpenAttachment(ctx, author, attachment.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(stored, original) {
		t.Fatal("the GIF bytes changed: the animation would be lost")
	}
	decoded, err := gif.DecodeAll(bytes.NewReader(stored))
	if err != nil {
		t.Fatalf("stored bytes are not a GIF: %v", err)
	}
	if len(decoded.Image) != 2 {
		t.Fatalf("frames: %d, want 2", len(decoded.Image))
	}
}
