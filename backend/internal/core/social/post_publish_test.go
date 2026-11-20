package social

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

func TestAtomicPostUploadAndRetry(t *testing.T) {
	s, ctx := socialTestService(t)
	author := attachmentUser(t, s, ctx, "publisher")
	if _, err := s.pool.Exec(ctx, `INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')`,
		author, secure.TokenHash("publisher-session")); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	NewHandler(s, auth.NewService(s.pool, nil, s.content, time.Hour)).Register(mux)
	const key = "00acd123-1234-4234-8234-000000000001"
	makeForm := func(data []byte) ([]byte, string) {
		t.Helper()
		var raw bytes.Buffer
		writer := multipart.NewWriter(&raw)
		if err := writer.WriteField("audience", "public"); err != nil {
			t.Fatal(err)
		}
		image, err := writer.CreateFormFile("image", "photo.gif")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = image.Write(data); err != nil {
			t.Fatal(err)
		}
		if err = writer.Close(); err != nil {
			t.Fatal(err)
		}
		return raw.Bytes(), writer.FormDataContentType()
	}
	send := func(body []byte, contentType, clientId string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/posts", bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer publisher-session")
		req.Header.Set("Content-Type", contentType)
		req.Header.Set("Idempotency-Key", clientId)
		out := httptest.NewRecorder()
		mux.ServeHTTP(out, req)
		return out
	}
	bad, badType := makeForm([]byte("not a picture"))
	if w := send(bad, badType, key); w.Code < 400 || w.Code >= 500 {
		t.Fatal(w.Code, w.Body.String())
	}
	anim := gifBytes(t)
	body, contentType := makeForm(anim)
	responses := make(chan *httptest.ResponseRecorder, 2)
	for range 2 {
		go func() { responses <- send(body, contentType, key) }()
	}
	var postID, attachmentID string
	for _, res := range []*httptest.ResponseRecorder{<-responses, <-responses, send(body, contentType, key)} {
		// The shared image slot can reject the overlapping upload. The replay
		// after the slot is released must still return the same publication.
		if res.Code == http.StatusTooManyRequests && res.Header().Get("Retry-After") == "5" {
			continue
		}
		var post postDTO
		if res.Code != http.StatusCreated || json.Unmarshal(res.Body.Bytes(), &post) != nil || post.Attachment == nil || post.Attachment.Kind != "gif" {
			t.Fatal(res.Code, res.Body.String())
		}
		if postID != "" && (postID != post.ID || attachmentID != post.Attachment.ID) {
			t.Fatal("repeated request returned another post or file")
		}
		postID, attachmentID = post.ID, post.Attachment.ID
	}
	if postID == "" {
		t.Fatal("no upload succeeded")
	}
	var posts, attachments int
	if err := s.pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM social_posts), (SELECT count(*) FROM social_attachments)`).
		Scan(&posts, &attachments); err != nil || posts != 1 || attachments != 1 {
		t.Fatal(posts, attachments, err)
	}
	if res := send([]byte(`{"body":"legacy post","audience":"public"}`), "application/json", ""); res.Code != http.StatusCreated {
		t.Fatal(res.Code, res.Body.String())
	}
}
