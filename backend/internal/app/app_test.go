package app

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/danii1kq/srunal/internal/platform/config"
)

func TestRetiredChatRoutesAreUnavailable(t *testing.T) {
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	handler, err := NewAPI(context.Background(), config.Config{ContentKey: key, IdentityKey: key, HMACIndexKey: key, DeliveryKey: key}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, request := range []struct{ method, path string }{
		{"GET", "/api/v1/conversations"}, {"POST", "/api/v1/conversations"},
		{"POST", "/api/v1/conversations/groups"}, {"GET", "/api/v1/conversations/1/messages"},
		{"POST", "/api/v1/conversations/1/attachments"}, {"GET", "/api/v1/events/stream?conversation=1"},
	} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(request.method, request.path, nil))
		if response.Code != 404 || !strings.Contains(response.Header().Get("Content-Type"), "application/json") {
			t.Fatalf("retired %s %s returned %d", request.method, request.path, response.Code)
		}
	}
}

func TestImportedAppsAreRegisteredBehindAuthentication(t *testing.T) {
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	handler, err := NewAPI(context.Background(), config.Config{ContentKey: key, IdentityKey: key, HMACIndexKey: key, DeliveryKey: key}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/v1/tinder/profile", "/api/v1/farm", "/api/v1/aura"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 401 {
			t.Fatalf("%s returned %d", path, w.Code)
		}
	}
}

func TestPublicConfigContainsOnlyBotLink(t *testing.T) {
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	handler, err := NewAPI(context.Background(), config.Config{ContentKey: key, IdentityKey: key, HMACIndexKey: key, DeliveryKey: key, BotUsername: "srunal_bot", BotToken: "private-token"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/config", nil))
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"bot_url":"https://t.me/srunal_bot","mini_app_url":"https://t.me/srunal_bot"}` {
		t.Fatalf("unexpected public config: %d %s", w.Code, w.Body.String())
	}
}

func TestSPAShellIsRevalidatedAfterRelease(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	for file, body := range map[string]string{"index.html": "<html>SruNal</html>", "assets/app-hash.js": "console.log('release')"} {
		if err := os.WriteFile(filepath.Join(dir, file), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	mux := http.NewServeMux()
	serveSPA(mux, dir)
	for _, path := range []string{"/", "/index.html", "/calendar", "/assets/app-hash.js", "/assets/previous-release.js"} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		want := "no-cache"
		wantStatus := http.StatusOK
		if path == "/assets/previous-release.js" {
			wantStatus = http.StatusNotFound
		}
		if path == "/index.html" {
			wantStatus = http.StatusMovedPermanently
		}
		if path == "/assets/app-hash.js" {
			want = "public, max-age=31536000, immutable"
		}
		if w.Code != wantStatus || w.Header().Get("Cache-Control") != want {
			t.Fatal(path, w.Code, w.Header().Get("Cache-Control"))
		}
	}
}

func TestSPAEncodedAssets(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string]string{"main.js": "original", "main.js.br": "brotli data", "main.js.gz": "gzip data"} {
		if err := os.WriteFile(filepath.Join(dir, "assets", name), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	mux := http.NewServeMux()
	serveSPA(mux, dir)
	for _, test := range []struct {
		accept, encoding, body string
		status                 int
	}{
		{"br, gzip", "br", "brotli data", 200},
		{"br;q=0.5, gzip;q=1", "gzip", "gzip data", 200},
		{"br;q=0, gzip;q=0.5", "gzip", "gzip data", 200},
		{"br;q=0.6, identity;q=1", "", "original", 200},
		{"identity", "", "original", 200},
		{"", "", "original", 200},
		{"*;q=0", "", "No acceptable encoding\n", 406},
	} {
		r := httptest.NewRequest(http.MethodGet, "/assets/main.js", nil)
		r.Header.Set("Accept-Encoding", test.accept)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != test.status || w.Header().Get("Content-Encoding") != test.encoding ||
			w.Header().Get("Vary") != "Accept-Encoding" || w.Body.String() != test.body {
			t.Fatalf("%q: %d %v %q", test.accept, w.Code, w.Header(), w.Body.String())
		}
	}
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/assets/main.js.br", nil))
	if w.Code != http.StatusNotFound {
		t.Fatalf("sidecar was publicly accessible: %d", w.Code)
	}
}
