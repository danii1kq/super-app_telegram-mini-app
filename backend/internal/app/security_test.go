package app

import (
	"context"
	"encoding/base64"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/danii1kq/srunal/internal/platform/config"
)

func TestSecurityHeadersReachEveryResponse(t *testing.T) {
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	handler, err := NewAPI(context.Background(), config.Config{ContentKey: key, IdentityKey: key, HMACIndexKey: key, DeliveryKey: key}, nil)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/nothing", nil))

	want := map[string]string{
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy":        "strict-origin-when-cross-origin",
		"X-Frame-Options":        "SAMEORIGIN",
	}
	for header, value := range want {
		if got := w.Header().Get(header); got != value {
			t.Errorf("%s = %q, want %q", header, got, value)
		}
	}
	if got := w.Header().Get("Permissions-Policy"); got == "" {
		t.Error("no Permissions-Policy header")
	}
	csp := w.Header().Get("Content-Security-Policy")
	for _, directive := range []string{"default-src 'self'", "object-src 'none'", "script-src 'self' https://telegram.org", "frame-ancestors 'self' https://web.telegram.org"} {
		if !strings.Contains(csp, directive) {
			t.Errorf("CSP %q is missing %q", csp, directive)
		}
	}
}

func TestDocgenKeepsItsOwnHeaders(t *testing.T) {
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	handler, err := NewAPI(context.Background(), config.Config{ContentKey: key, IdentityKey: key, HMACIndexKey: key, DeliveryKey: key}, nil)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/docgen/", nil))
	if got := w.Header().Get("Content-Security-Policy"); got != "" {
		t.Errorf("Docgen got the SruNal policy %q", got)
	}
}
