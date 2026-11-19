package art

import (
	"bytes"
	"image"
	"image/png"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
)

func TestPreviewBudgetAndHiddenMedia(t *testing.T) {
	s, mux := fixture(t)
	frame := image.NewNRGBA(image.Rect(0, 0, 1200, 900))
	random := rand.New(rand.NewSource(42))
	_, _ = random.Read(frame.Pix)
	var raw bytes.Buffer
	if err := png.Encode(&raw, frame); err != nil {
		t.Fatal(err)
	}
	p, err := s.Upload(t.Context(), 1, raw.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	path := "/media/" + strconv.FormatInt(p.ID, 10)
	if denied := request(t, mux, 2, "GET", path+"?size=preview", nil); denied.Code != 404 {
		t.Fatalf("draft preview status %d", denied.Code)
	}
	n := post(t, s, 1, p)
	original := request(t, mux, 2, "GET", path, nil)
	if original.Code != 200 {
		t.Fatal(original.Code)
	}
	for _, legacy := range []bool{false, true} {
		if legacy {
			if _, err := s.pool.Exec(t.Context(), `UPDATE art_media SET preview_sealed=NULL,preview_key_id=NULL,preview_mime=NULL,preview_bytes=0 WHERE id=$1`, p.ID); err != nil {
				t.Fatal(err)
			}
		}
		preview := request(t, mux, 2, "GET", path+"?size=preview", nil)
		image, _, err := image.Decode(bytes.NewReader(preview.Body.Bytes()))
		if preview.Code != 200 || err != nil {
			t.Fatal(preview.Code, err)
		}
		if preview.Body.Len() > previewLimit || max(image.Bounds().Dx(), image.Bounds().Dy()) > previewEdge || preview.Header().Get("Content-Type") != "image/png" {
			t.Fatalf("invalid transparent preview: %v, %d bytes", image.Bounds(), preview.Body.Len())
		}
		t.Logf("legacy=%t: %d B original, %d B preview", legacy, original.Body.Len(), preview.Body.Len())
	}
	if _, err := s.pool.Exec(t.Context(), `UPDATE art_posts SET hidden_at=now() WHERE id=$1`, n); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"", "?size=preview"} {
		if w := request(t, mux, 1, "GET", path+suffix, nil); w.Code != 404 {
			t.Fatalf("hidden media still visible: %d", w.Code)
		}
	}
}

func TestRulesGatePersistsEachScope(t *testing.T) {
	s, _ := fixture(t)
	sessions := auth.NewService(s.pool, nil, s.content, time.Hour)
	sessions.EnforceRules()
	mux := http.NewServeMux()
	auth.NewHandler(nil, sessions, false).Register(mux)
	NewHandler(s, sessions).Register(mux)

	call := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer art-1")
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w
	}
	for _, scenario := range []struct {
		method, url, body, scope string
		code                     int
	}{
		{"GET", "/art/feed", "", "srunal", 403},
		{"PUT", "/me/rules/art", `{"version":1}`, "srunal", 403},
		{"PUT", "/me/rules/srunal", `{"version":2}`, "", 409},
		{"PUT", "/me/rules/srunal", `{"version":1}`, "", 200},
		{"GET", "/art/feed", "", "art", 403},
		{"PUT", "/me/rules/art", `{"version":1}`, "", 200},
		{"GET", "/art/feed", "", "", 200},
	} {
		response := call(scenario.method, scenario.url, scenario.body)
		if response.Code != scenario.code || scenario.scope != "" && !strings.Contains(response.Body.String(), `"scope":"`+scenario.scope+`"`) {
			t.Fatalf("%s %s: %d %s", scenario.method, scenario.url, response.Code, response.Body.String())
		}
	}
}

func TestShareFallbackUsesBotStart(t *testing.T) {
	s, _ := fixture(t)
	mux := http.NewServeMux()
	NewHandler(s, auth.NewService(s.pool, nil, s.content, time.Hour)).RegisterSharing(mux, "https://app.example", "https://t.me/srunal_test_bot")
	n := post(t, s, 1, picture(t, s, 1))
	response := request(t, mux, 2, "POST", "/share/post/"+strconv.FormatInt(n, 10), nil)
	if response.Code != 200 || !strings.Contains(response.Body.String(), "?start=art_post_"+strconv.FormatInt(n, 10)) {
		t.Fatalf("fallback share: %d %s", response.Code, response.Body.String())
	}
}
