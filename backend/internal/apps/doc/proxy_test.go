package doc

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDocgenProxyKeepsAuthAndStripsOnlyMountPrefix(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.RequestURI() != "/api/me/orders?limit=5" || r.Header.Get("X-Telegram-Init-Data") != "signed-test-payload" {
			t.Error("lost path or Telegram authentication")
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"orders":[]}`))
	}))
	defer upstream.Close()
	mux := http.NewServeMux()
	NewClient(upstream.URL, "").RegisterWeb(mux)
	r := httptest.NewRequest("GET", "/docgen/api/me/orders?limit=5", nil)
	r.Header.Set("X-Telegram-Init-Data", "signed-test-payload")
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != 200 || w.Body.String() != `{"orders":[]}` {
		t.Fatal(w.Code, w.Body.String())
	}
	private := httptest.NewRecorder()
	mux.ServeHTTP(private, httptest.NewRequest("POST", "/docgen/api/internal/operator/bind", nil))
	if private.Code != 404 {
		t.Fatal("internal credential endpoint exposed", private.Code)
	}
}
