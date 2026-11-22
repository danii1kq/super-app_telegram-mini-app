package art

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5/pgxpool"
)

func fixture(t *testing.T) (*Service, *http.ServeMux) {
	t.Helper()
	dsn := os.Getenv("SRUNAL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SRUNAL_TEST_DATABASE_URL")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("art_test_%d", time.Now().UnixNano())
	if _, err = admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE"); admin.Close() })
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	files, err := os.ReadDir("../../../../db/migrations")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range files {
		if !strings.HasSuffix(f.Name(), ".up.sql") {
			continue
		}
		raw, err := os.ReadFile("../../../../db/migrations/" + f.Name())
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(f.Name(), err)
		}
	}
	for n := 1; n <= 4; n++ {
		if _, err = pool.Exec(ctx, `INSERT INTO users(id,telegram_id_lookup,telegram_id_sealed,key_id,public_name,username)OVERRIDING SYSTEM VALUE VALUES($1,$2,''::bytea,'test',$2,$3)`, n, fmt.Sprintf("Artist %d", n), fmt.Sprintf("artist_%d", n)); err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, `INSERT INTO sessions(token_hash,user_id,expires_at)VALUES($1,$2,now()+interval '1 hour')`, secure.TokenHash(fmt.Sprintf("art-%d", n)), n); err != nil {
			t.Fatal(err)
		}
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	db := &postgres.Pool{Pool: pool}
	s := NewService(db, cipher)
	mux := http.NewServeMux()
	NewHandler(s, auth.NewService(db, nil, cipher, time.Hour)).Register(mux)
	return s, mux
}
func request(t *testing.T, mux *http.ServeMux, user int, method, path string, input any) *httptest.ResponseRecorder {
	t.Helper()
	var raw []byte
	if input != nil {
		var err error
		raw, err = json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
	}
	r := httptest.NewRequest(method, "/api/v1/art"+path, bytes.NewReader(raw))
	r.Header.Set("Authorization", fmt.Sprintf("Bearer art-%d", user))
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}
func picture(t *testing.T, s *Service, owner int64) Picture {
	t.Helper()
	var raw bytes.Buffer
	if err := png.Encode(&raw, image.NewNRGBA(image.Rect(0, 0, 20, 30))); err != nil {
		t.Fatal(err)
	}
	p, err := s.Upload(context.Background(), owner, raw.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	return p
}
func post(t *testing.T, s *Service, owner int64, pictures ...Picture) int64 {
	t.Helper()
	ids := []string{}
	for _, p := range pictures {
		ids = append(ids, strconv.FormatInt(p.ID, 10))
	}
	n, err := s.Create(context.Background(), owner, NewPost{Title: "Moon study", Tags: []string{"#Скетч"}, Pictures: ids})
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func TestPhotoOnlyAndEventFormats(t *testing.T) {
	s, mux := fixture(t)
	ctx := context.Background()
	draft := picture(t, s, 1)
	created := request(t, mux, 1, "POST", "/posts", NewPost{Pictures: []string{fmt.Sprint(draft.ID)}})
	var artwork Post
	if created.Code != 200 || json.Unmarshal(created.Body.Bytes(), &artwork) != nil || artwork.Title != "" || len(artwork.Pictures) != 1 {
		t.Fatal(created.Code, created.Body.String())
	}
	input := NewContest{Title: "Color study", Task: "Draw", EndsAt: time.Now().Add(time.Hour), Kind: "palette", Palette: []string{"#123456", "#123456", "#abcdef", "#ddaa88", "#111111"}}
	if request(t, mux, 1, "POST", "/contests", input).Code != 400 {
		t.Fatal("duplicate palette allowed")
	}
	input.Palette[1] = "#222222"
	created = request(t, mux, 1, "POST", "/contests", input)
	var event Contest
	if created.Code != 200 || json.Unmarshal(created.Body.Bytes(), &event) != nil || event.Kind != "palette" || len(event.Palette) != 5 || event.Palette[2] != "#ABCDEF" {
		t.Fatal(created.Code, created.Body.String())
	}
	input.Kind, input.TrackURL = "music", "http://example.com/track"
	if request(t, mux, 1, "POST", "/contests", input).Code != 400 {
		t.Fatal("non-HTTPS track allowed")
	}
	input.TrackURL = "https://example.com/track"
	created = request(t, mux, 1, "POST", "/contests", input)
	if created.Code != 200 || json.Unmarshal(created.Body.Bytes(), &event) != nil || event.TrackURL != input.TrackURL || len(event.Palette) != 0 {
		t.Fatal(created.Code, created.Body.String())
	}
	input.Kind = "dtiys"
	if request(t, mux, 1, "POST", "/contests", input).Code != 400 {
		t.Fatal("DTIYS without reference allowed")
	}
	var raw bytes.Buffer
	if err := png.Encode(&raw, image.NewNRGBA(image.Rect(0, 0, 8, 8))); err != nil {
		t.Fatal(err)
	}
	ref, err := s.UploadContestFile(ctx, 1, 0, "reference.png", raw.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	input.Files = []string{fmt.Sprint(ref.ID)}
	created = request(t, mux, 1, "POST", "/contests", input)
	if created.Code != 200 || json.Unmarshal(created.Body.Bytes(), &event) != nil || event.Kind != "dtiys" || len(event.Files) != 1 || event.Files[0].ID != ref.ID {
		t.Fatal(created.Code, created.Body.String())
	}
	if err = s.DeleteContestFile(ctx, 1, ref.ID); err == nil {
		t.Fatal("last reference deleted")
	}
}

func TestFeedbackQuestion(t *testing.T) {
	s, mux := fixture(t)
	draft := picture(t, s, 1)
	input := NewPost{Title: "Study", Pictures: []string{strconv.FormatInt(draft.ID, 10)}, FeedbackQuestion: strings.Repeat("я", 241)}
	if response := request(t, mux, 1, "POST", "/posts", input); response.Code != 400 {
		t.Fatal(response.Code, response.Body.String())
	}
	input.FeedbackQuestion = "  Как читается силуэт?  "
	created := request(t, mux, 1, "POST", "/posts", input)
	var item Post
	if created.Code != 200 || json.Unmarshal(created.Body.Bytes(), &item) != nil || item.FeedbackQuestion != "Как читается силуэт?" {
		t.Fatal(created.Code, created.Body.String())
	}
	feed := request(t, mux, 2, "GET", "/feed", nil)
	if feed.Code != 200 || !strings.Contains(feed.Body.String(), input.FeedbackQuestion[2:len(input.FeedbackQuestion)-2]) {
		t.Fatal(feed.Code, feed.Body.String())
	}
}

func TestSharePreview(t *testing.T) {
	s, mux := fixture(t)
	NewHandler(s, auth.NewService(s.pool, nil, s.content, time.Hour)).RegisterSharing(mux, "https://app.example", "https://t.me/test_bot/art")
	n := post(t, s, 1, picture(t, s, 1))
	path := fmt.Sprintf("/share/post/%d", n)
	owner := request(t, mux, 1, "POST", path, nil)
	var share struct{ URL string }
	if owner.Code != 200 || json.Unmarshal(owner.Body.Bytes(), &share) != nil || !strings.HasPrefix(share.URL, "https://app.example"+sharePath) {
		t.Fatal(owner.Code, owner.Body.String())
	}
	previewPath := strings.TrimPrefix(share.URL, "https://app.example")
	read := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w
	}
	html := read(previewPath)
	if html.Code != 200 || !strings.Contains(html.Body.String(), "og:image") || !strings.Contains(html.Body.String(), fmt.Sprintf("startapp=art_post_%d", n)) {
		t.Fatal(html.Code, html.Body.String())
	}
	cover := read(previewPath + "/cover")
	if cover.Code != 200 || cover.Header().Get("Content-Type") != "image/png" {
		t.Fatal(cover.Code, cover.Header())
	}
	if read(previewPath+"x/cover").Code != 404 {
		t.Fatal("tampered preview served")
	}
	other := request(t, mux, 2, "POST", path, nil)
	if other.Code != 200 || strings.Contains(other.Body.String(), sharePath) || !strings.Contains(other.Body.String(), "startapp=art_post_") {
		t.Fatal(other.Code, other.Body.String())
	}
	postPath := fmt.Sprintf("/posts/%d", n)
	if update := request(t, mux, 2, "PATCH", postPath, map[string]bool{"nsfw": true}); update.Code != 404 {
		t.Fatal("non-owner could change NSFW", update.Code, update.Body.String())
	}
	if update := request(t, mux, 1, "PATCH", postPath, map[string]bool{"nsfw": true}); update.Code != 200 {
		t.Fatal(update.Code, update.Body.String())
	}
	if item := request(t, mux, 2, "GET", postPath, nil); item.Code != 200 || !strings.Contains(item.Body.String(), `"nsfw":true`) {
		t.Fatal(item.Code, item.Body.String())
	}
	if page := read(previewPath); page.Code != 200 || strings.Contains(page.Body.String(), "og:image") || read(previewPath+"/cover").Code != 404 {
		t.Fatal("marked artwork exposed through a previous share", page.Code, page.Body.String())
	}
	gallery := request(t, mux, 1, "POST", "/share/gallery/1", nil)
	if gallery.Code != 200 || json.Unmarshal(gallery.Body.Bytes(), &share) != nil {
		t.Fatal(gallery.Code, gallery.Body.String())
	}
	galleryPath := strings.TrimPrefix(share.URL, "https://app.example")
	if page := read(galleryPath); page.Code != 200 || strings.Contains(page.Body.String(), "og:image") || read(galleryPath+"/cover").Code != 404 {
		t.Fatal("marked artwork exposed through gallery share", page.Code, page.Body.String())
	}
	if update := request(t, mux, 1, "PATCH", postPath, map[string]bool{"nsfw": false}); update.Code != 200 || read(previewPath+"/cover").Code != 200 {
		t.Fatal("could not remove NSFW marker", update.Code, update.Body.String())
	}
	if err := s.DeletePost(context.Background(), 1, n); err != nil {
		t.Fatal(err)
	}
	if read(previewPath+"/cover").Code != 404 {
		t.Fatal("deleted artwork still served")
	}
}
func TestPublishNSFW(t *testing.T) {
	s, mux := fixture(t)
	p := picture(t, s, 1)
	w := request(t, mux, 1, "POST", "/posts", NewPost{NSFW: true, Pictures: []string{fmt.Sprint(p.ID)}})
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"nsfw":true`) {
		t.Fatal(w.Code, w.Body.String())
	}
	w = request(t, mux, 2, "GET", "/feed?author=1", nil)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"nsfw":true`) {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestArtCommentReplies(t *testing.T) {
	s, mux := fixture(t)
	ctx := context.Background()
	artwork := post(t, s, 1, picture(t, s, 1))
	path := fmt.Sprintf("/posts/%d/comments", artwork)
	create := func(viewer int, path string, fields map[string]string, want int) {
		t.Helper()
		if w := request(t, mux, viewer, "POST", path, fields); w.Code != want {
			t.Fatalf("POST %s: %d, want %d: %s", path, w.Code, want, w.Body.String())
		}
	}
	list := func(viewer int) []Comment {
		t.Helper()
		w := request(t, mux, viewer, "GET", path, nil)
		if w.Code != http.StatusOK {
			t.Fatal(w.Code, w.Body.String())
		}
		var data struct{ Items []Comment }
		if err := json.Unmarshal(w.Body.Bytes(), &data); err != nil {
			t.Fatal(err)
		}
		return data.Items
	}
	create(2, path, map[string]string{"body": "Nice colors"}, http.StatusOK)
	comments := list(3)
	if len(comments) != 1 || comments[0].ReplyTo != nil {
		t.Fatal(comments)
	}
	parent := comments[0]
	reply := map[string]string{"body": "Thank you", "reply_to": fmt.Sprint(parent.ID)}
	create(3, path, reply, http.StatusOK)
	comments = list(3)
	if len(comments) != 2 || comments[0].ReplyTo == nil {
		t.Fatal(comments)
	}
	quote := comments[0].ReplyTo
	if quote.ID != parent.ID || quote.Author.ID != 2 || quote.Author.Name != "Artist 2" || quote.Body != parent.Body {
		t.Fatal(quote)
	}
	replyID := comments[0].ID
	create(3, path, map[string]string{"body": "Nested reply", "reply_to": fmt.Sprint(replyID)}, http.StatusOK)
	if w := request(t, mux, 3, "GET", path+"?view=thread", nil); w.Code != 200 ||
		!strings.Contains(w.Body.String(), `"reply_count":1`) || strings.Contains(w.Body.String(), "Nested reply") {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request(t, mux, 3, "GET", fmt.Sprintf("%s?view=thread&parent_id=%d", path, replyID), nil); w.Code != 200 ||
		!strings.Contains(w.Body.String(), "Nested reply") {
		t.Fatal(w.Code, w.Body.String())
	}
	w := request(t, mux, 3, "GET", fmt.Sprintf("%s?view=branch&parent_id=%d", path, parent.ID), nil)
	var tree struct{ Items []Comment }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &tree) != nil || len(tree.Items) != 2 ||
		tree.Items[0].ID != replyID || tree.Items[0].ParentID != parent.ID ||
		tree.Items[1].ParentID != replyID || tree.Items[1].ReplyTo != nil {
		t.Fatal(w.Code, w.Body.String())
	}
	entries := list(3)
	if w := request(t, mux, 3, "DELETE", fmt.Sprintf("/comments/%d", entries[0].ID), nil); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	other := post(t, s, 1, picture(t, s, 1))
	create(3, fmt.Sprintf("/posts/%d/comments", other), reply, http.StatusNotFound)
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id,blocked_id)VALUES(4,2)`); err != nil {
		t.Fatal(err)
	}
	if comments := list(4); len(comments) != 1 || comments[0].ReplyTo != nil || comments[0].Body != "Thank you" {
		t.Fatal("blocked quote exposed", comments)
	}
	create(4, path, reply, http.StatusNotFound)
	if w := request(t, mux, 4, "GET", fmt.Sprintf("%s?view=thread&parent_id=%d", path, parent.ID), nil); w.Code != 404 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request(t, mux, 2, "DELETE", fmt.Sprintf("/comments/%d", parent.ID), nil); w.Code != http.StatusOK {
		t.Fatal(w.Code, w.Body.String())
	}
	if comments := list(3); len(comments) != 1 || comments[0].ReplyTo != nil || comments[0].Body != "Thank you" {
		t.Fatal("deleted quote still present or reply removed", comments)
	}
	create(3, path, reply, http.StatusNotFound)
}

func TestArtCommentImage(t *testing.T) {
	s, mux := fixture(t)
	artwork := post(t, s, 1, picture(t, s, 1))
	path := fmt.Sprintf("/posts/%d/comments", artwork)
	var raw bytes.Buffer
	if err := png.Encode(&raw, image.NewNRGBA(image.Rect(0, 0, 900, 600))); err != nil {
		t.Fatal(err)
	}
	var uploaded string
	for range 2 {
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		part, err := form.CreateFormFile("image", "reply.png")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(raw.Bytes()); err != nil {
			t.Fatal(err)
		}
		if err := form.Close(); err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest("POST", "/api/v1/art"+path, &body)
		r.Header.Set("Authorization", "Bearer art-2")
		r.Header.Set("Content-Type", form.FormDataContentType())
		r.Header.Set("Idempotency-Key", "221aec72-a78d-44da-ad9a-28f05239f748")
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		var result struct{ ID string }
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.ID == "" {
			t.Fatal(w.Code, w.Body.String())
		}
		if uploaded != "" && result.ID != uploaded {
			t.Fatal("retried image created another comment")
		}
		uploaded = result.ID
	}
	preview := request(t, mux, 3, "GET", "/comments/"+uploaded+"/image", nil)
	full := request(t, mux, 3, "GET", "/comments/"+uploaded+"/image?size=full", nil)
	if preview.Code != 200 || full.Code != 200 || preview.Header().Get("Content-Type") != "image/webp" ||
		full.Header().Get("Content-Type") != "image/png" || preview.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatal(preview.Code, full.Code, preview.Header(), full.Header())
	}
	if _, err := s.pool.Exec(t.Context(), `UPDATE art_comments SET hidden_at=now() WHERE id=$1::text::bigint`, uploaded); err != nil {
		t.Fatal(err)
	}
	if w := request(t, mux, 2, "GET", "/comments/"+uploaded+"/image?size=full", nil); w.Code != 404 {
		t.Fatalf("hidden image status %d", w.Code)
	}
	if w := request(t, mux, 2, "GET", path+"?view=thread", nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"items":[]`) {
		t.Fatal(w.Code, w.Body.String())
	}
	if _, err := s.pool.Exec(t.Context(), `UPDATE art_comments SET hidden_at=NULL WHERE id=$1::text::bigint`, uploaded); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(t.Context(), `INSERT INTO social_blocks(blocker_id,blocked_id) VALUES(3,2)`); err != nil {
		t.Fatal(err)
	}
	if w := request(t, mux, 3, "GET", "/comments/"+uploaded+"/image", nil); w.Code != 404 {
		t.Fatalf("blocked image status %d", w.Code)
	}
	if w := request(t, mux, 1, "DELETE", "/comments/"+uploaded, nil); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var count int
	if err := s.pool.QueryRow(t.Context(), `SELECT count(*) FROM art_comment_media`).Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
}

func TestArtPublishingPrivacyAndProfile(t *testing.T) {
	s, mux := fixture(t)
	ctx := context.Background()
	p := picture(t, s, 1)
	sketch := picture(t, s, 1)
	if w := request(t, mux, 2, "GET", fmt.Sprintf("/media/%d", p.ID), nil); w.Code != 404 {
		t.Fatal("draft exposed", w.Code)
	}
	if _, err := s.Create(ctx, 2, NewPost{Title: "Stolen", Pictures: []string{fmt.Sprint(p.ID)}}); err == nil {
		t.Fatal("foreign image accepted")
	}
	n := post(t, s, 1, p, sketch)
	items, err := s.Feed(ctx, 2, FeedFilter{Tag: "СКЕТЧ"})
	if err != nil || len(items) != 1 || items[0].Pictures[0].ID != p.ID {
		t.Fatal(items, err)
	}
	if w := request(t, mux, 2, "GET", fmt.Sprintf("/media/%d", p.ID), nil); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if err = s.React(ctx, 2, n, "save", true); err != nil {
		t.Fatal(err)
	}
	if items, err = s.Feed(ctx, 3, FeedFilter{Mode: "saved"}); err != nil || len(items) != 0 {
		t.Fatal("saved list leaked", items, err)
	}
	if err = s.Follow(ctx, 2, 1, true); err != nil {
		t.Fatal(err)
	}
	if items, err = s.Feed(ctx, 2, FeedFilter{Mode: "following"}); err != nil || len(items) != 1 {
		t.Fatal(items, err)
	}
	if people, err := s.People(ctx, 1, 1, "followers", "", 0); err != nil || len(people) != 1 || people[0].ID != 2 {
		t.Fatal("follower without profile lost", people, err)
	}
	banner := picture(t, s, 1)
	settings := defaults()
	settings.Name = "Ink room"
	settings.Banner = fmt.Sprint(banner.ID)
	settings.Pinned = fmt.Sprint(n)
	settings.Tagline = "Ink and color"
	settings.Links = []Link{{Label: "Portfolio", URL: "https://example.com/ink"}}
	settings.HiddenBlocks = []string{"bio"}
	settings.Theme.Header = "centered"
	settings.Theme.BannerX = new(0)
	settings.Sections = []Section{{ID: "ink", Name: "Тушь", Cover: fmt.Sprint(n), Description: "Line work"}}
	if err = s.SaveProfile(ctx, 1, settings); err != nil {
		t.Fatal(err)
	}
	if w := request(t, mux, 2, "GET", fmt.Sprintf("/media/%d", banner.ID), nil); w.Code != 200 {
		t.Fatal("profile media hidden", w.Code, w.Body.String())
	}
	if err = s.UpdatePost(ctx, 1, n, new("ink"), nil); err != nil {
		t.Fatal(err)
	}
	bad := settings
	bad.Banner = fmt.Sprint(p.ID)
	if s.SaveProfile(ctx, 1, bad) == nil {
		t.Fatal("published image reused as banner")
	}
	if err = s.Comment(ctx, 2, n, "Nice line work", 0); err != nil {
		t.Fatal(err)
	}
	if w := request(t, mux, 2, "DELETE", fmt.Sprintf("/posts/%d", n), nil); w.Code != 404 {
		t.Fatal("foreign delete", w.Code)
	}
	if _, err = s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id,blocked_id)VALUES(2,1)`); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{fmt.Sprintf("/posts/%d", n), fmt.Sprintf("/media/%d", p.ID), "/profiles/1"} {
		if w := request(t, mux, 2, "GET", path, nil); w.Code != 404 {
			t.Fatal("block bypass", path, w.Code)
		}
	}
	if err = s.DeletePost(ctx, 1, n); err != nil {
		t.Fatal(err)
	}
	pr, err := s.Profile(ctx, 1, 1)
	if err != nil || pr.Settings.Pinned != "" || pr.Settings.Sections[0].Cover != "" {
		t.Fatal("stale pin", pr, err)
	}
	if pr.Settings.Tagline != settings.Tagline || len(pr.Settings.Links) != 1 || pr.Settings.Links[0] != settings.Links[0] ||
		len(pr.Settings.HiddenBlocks) != 1 || pr.Settings.HiddenBlocks[0] != "bio" || pr.Settings.Theme.Header != "centered" ||
		pr.Settings.Theme.BannerX == nil || *pr.Settings.Theme.BannerX != 0 || pr.Settings.Sections[0].Description != "Line work" {
		t.Fatal("deleting artwork lost appearance settings", pr.Settings)
	}
	if _, _, err = s.OpenMedia(ctx, 1, p.ID); err == nil {
		t.Fatal("deleted artwork still accessible")
	}
}

func TestArtLegacyProfileAppearance(t *testing.T) {
	s, mux := fixture(t)
	ctx := context.Background()
	legacy := json.RawMessage(`{"name":"Legacy","blocks":["pinned","gallery","categories","bio"],"theme":{"background":"#111111","text":"#ffffff","accent":"#3688cc","font":"mono","layout":"large","radius":0,"border":true}}`)
	if _, err := s.pool.Exec(ctx, `INSERT INTO art_profiles(user_id,settings) VALUES(1,$1)`, legacy); err != nil {
		t.Fatal(err)
	}
	verify := func(w *httptest.ResponseRecorder) {
		t.Helper()
		if w.Code != http.StatusOK {
			t.Fatal(w.Code, w.Body.String())
		}
		var profile Profile
		if err := json.Unmarshal(w.Body.Bytes(), &profile); err != nil {
			t.Fatal(err)
		}
		p := profile.Settings
		if strings.Join(p.Blocks, ",") != "pinned,gallery,categories,bio,links" || p.Theme.Background != "#111111" ||
			p.Theme.Font != "mono" || p.Theme.Layout != "large" || p.Theme.Radius != 0 || !p.Theme.Border ||
			p.Theme.Header != "classic" || p.Theme.AvatarShape != "circle" || p.Theme.BannerFit != "cover" || p.Theme.Pattern != "none" ||
			p.Theme.BannerX == nil || *p.Theme.BannerX != 50 || p.Theme.BannerY == nil || *p.Theme.BannerY != 50 ||
			p.Theme.BackgroundOpacity == nil || *p.Theme.BackgroundOpacity != 22 || p.Theme.Gap == nil || *p.Theme.Gap != 14 ||
			p.Links == nil || p.HiddenBlocks == nil || p.Sections == nil || p.Tags == nil {
			t.Fatal("legacy appearance changed or incomplete", p)
		}
	}
	verify(request(t, mux, 2, "GET", "/profiles/1", nil))
	verify(request(t, mux, 1, "PUT", "/profile", legacy))
}
func TestArtConcurrentPublishAndContest(t *testing.T) {
	s, mux := fixture(t)
	ctx := context.Background()
	p := picture(t, s, 1)
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := s.Create(ctx, 1, NewPost{Title: "Only once", Pictures: []string{fmt.Sprint(p.ID)}})
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	success := 0
	for err := range results {
		if err == nil {
			success++
		}
	}
	if success != 1 {
		t.Fatal("duplicate publish", success)
	}
	one := post(t, s, 1, picture(t, s, 1))
	two := post(t, s, 2, picture(t, s, 2))
	contest, err := s.CreateContest(ctx, 3, NewContest{Title: "Moon", Task: "Draw the moon", EndsAt: time.Now().Add(time.Hour)})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.ContestAction(ctx, 1, contest, one, false); err != nil {
		t.Fatal(err)
	}
	if err = s.ContestAction(ctx, 2, contest, two, false); err != nil {
		t.Fatal(err)
	}
	if s.ContestAction(ctx, 1, contest, one, true) == nil {
		t.Fatal("self vote accepted")
	}
	if err = s.ContestAction(ctx, 4, contest, one, true); err != nil {
		t.Fatal(err)
	}
	if err = s.ContestAction(ctx, 4, contest, two, true); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = s.pool.QueryRow(ctx, `SELECT count(*) FROM art_votes WHERE contest_id=$1`, contest).Scan(&count); err != nil || count != 1 {
		t.Fatal("duplicate votes", count, err)
	}
	open, err := s.Contests(ctx, 4, contest, 0)
	if err != nil || len(open) != 1 || open[0].Ended || open[0].Winner != "" {
		t.Fatal("winner reported while the contest is open", open, err)
	}
	if _, err = s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id,blocked_id) VALUES (3,4)`); err != nil {
		t.Fatal(err)
	}
	if w := request(t, mux, 4, "PUT", fmt.Sprintf("/contests/%d/vote", contest), map[string]string{"post": fmt.Sprint(one)}); w.Code != 404 {
		t.Fatal("blocked viewer could vote", w.Code)
	}
	if _, err = s.pool.Exec(ctx, `DELETE FROM social_blocks WHERE blocker_id=3 AND blocked_id=4`); err != nil {
		t.Fatal(err)
	}
	if _, err = s.pool.Exec(ctx, `UPDATE art_contests SET ends_at=now()-interval '1 second' WHERE id=$1`, contest); err != nil {
		t.Fatal(err)
	}
	if s.ContestAction(ctx, 4, contest, one, true) == nil {
		t.Fatal("late vote accepted")
	}
	c, err := s.Contests(ctx, 4, contest, 0)
	if err != nil || len(c) != 1 || !c[0].Ended || c[0].Winner != fmt.Sprint(two) {
		t.Fatal(c, err)
	}
	if _, err = s.pool.Exec(ctx, `INSERT INTO user_restrictions(user_id,kind,reason,issued_by)VALUES(3,'ban','test',4)`); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Feed(ctx, 4, FeedFilter{Contest: contest}); err == nil {
		t.Fatal("banned contest still visible")
	}
}
