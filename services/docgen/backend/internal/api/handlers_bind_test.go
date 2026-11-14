package api

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOperatorBindRequiresPrivateRelaySecret(t *testing.T) {
	s := testServer(t)
	s.cfg.Bot.RelaySecret = "relay-secret"
	for _, secret := range []string{"", "wrong"} {
		r := httptest.NewRequest("POST", "/api/internal/operator/bind", strings.NewReader(`{"chat_id":42,"operator":"@owner","password":"test-password-long"}`))
		r.Header.Set("X-SruNal-Relay-Secret", secret)
		w := httptest.NewRecorder()
		s.handleOperatorBind(w, r)
		if w.Code != 401 {
			t.Fatal("untrusted relay accepted", w.Code)
		}
	}
}
