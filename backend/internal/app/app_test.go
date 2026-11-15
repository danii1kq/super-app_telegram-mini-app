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
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"bot_url":"https://t.me/srunal_bot"}` {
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
