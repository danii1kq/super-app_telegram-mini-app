package auth

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestLoginLimiterUsesTrustedProxyAddress(t *testing.T) {
	limiter := newLoginLimiter(1, time.Minute, true)
	handler := limiter.guard(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	for _, test := range []struct {
		forwarded string
		status    int
	}{
		{"192.0.2.1", http.StatusNoContent},
		{"::ffff:192.0.2.1", http.StatusTooManyRequests},
		{"2001:db8::1", http.StatusNoContent},
		{"invalid", http.StatusNoContent},
		{"192.0.2.3, 192.0.2.4", http.StatusTooManyRequests},
	} {
		r := httptest.NewRequest(http.MethodPost, "/api/v1/auth/telegram", nil)
		r.RemoteAddr = "10.0.0.2:1234"
		r.Header.Set("X-Real-IP", test.forwarded)
		if addr := clientAddress(r, false); addr != "10.0.0.2" {
			t.Fatalf("direct request identified as %q", addr)
		}
		w := httptest.NewRecorder()
		handler(w, r)
		if w.Code != test.status {
			t.Fatalf("forwarded %q: status = %d, want %d", test.forwarded, w.Code, test.status)
		}
		if w.Code == http.StatusTooManyRequests && (w.Header().Get("Retry-After") == "" || !strings.Contains(w.Body.String(), `"code":"login_rate_limited"`)) {
			t.Fatalf("rate limit response missing metadata: %s", w.Body.String())
		}
	}
}

func TestLoginResponsesDisableStorage(t *testing.T) {
	mux := http.NewServeMux()
	NewDevHandler(nil).Register(mux)
	NewHandler(nil, nil, false).Register(mux)
	for _, path := range []string{"/api/v1/auth/dev", "/api/v1/auth/telegram"} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("POST", path, strings.NewReader("{")))
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Errorf("%s cache policy %q", path, got)
		}
	}
}

func TestLoginLimiterCapsTrackedAddresses(t *testing.T) {
	limiter := newLoginLimiter(2, time.Minute, false)
	for i := range maxLoginAddresses {
		if ok, _ := limiter.allow(fmt.Sprint(i)); !ok {
			t.Fatalf("rejected tracked address %d", i)
		}
	}
	if ok, _ := limiter.allow("new"); ok || len(limiter.seen) != maxLoginAddresses {
		t.Fatal("accepted a new address at capacity")
	}
	if ok, _ := limiter.allow("0"); !ok {
		t.Fatal("existing address rejected at capacity")
	}
	limiter.resetAt = time.Now().Add(-time.Second)
	if ok, _ := limiter.allow("new"); !ok || len(limiter.seen) != 1 {
		t.Fatal("window did not reset")
	}
}
