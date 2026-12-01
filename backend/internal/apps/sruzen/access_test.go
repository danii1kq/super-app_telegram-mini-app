package sruzen

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestSruZenAccessGrantRevocationAndPrivacyErasure(t *testing.T) {
	provider := &blockingProvider{started: make(chan struct{}), release: make(chan struct{}, 1)}
	f := newZenFixture(t, provider)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, `UPDATE users SET sruzen_access=false WHERE id=2`); err != nil {
		t.Fatal(err)
	}
	const grantPath = "/api/v1/admin/users/2/sruzen-access"
	change := func(actor int, enabled bool) *httptest.ResponseRecorder {
		return f.request(t, actor, http.MethodPut, grantPath, map[string]bool{"enabled": enabled}, "")
	}
	hidden := f.request(t, 2, http.MethodGet, chatSessionsPath, nil, "")
	if hidden.Code != http.StatusForbidden || !strings.Contains(hidden.Body.String(), "zen_access_required") {
		t.Fatal(hidden.Code, hidden.Body.String())
	}
	if denied := change(2, true); denied.Code != http.StatusForbidden {
		t.Fatal("non-admin could grant access", denied.Code)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE users SET role='moderator' WHERE id=3`); err != nil {
		t.Fatal(err)
	}
	if denied := change(3, true); denied.Code != http.StatusForbidden {
		t.Fatal("moderator could grant access", denied.Code)
	}
	if granted := change(1, true); granted.Code != http.StatusOK {
		t.Fatal(granted.Code, granted.Body.String())
	}
	if repeated := change(1, true); repeated.Code != http.StatusOK {
		t.Fatal(repeated.Code, repeated.Body.String())
	}
	var grants int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM social_moderation_actions
	  WHERE target_kind='user' AND target_id=2 AND action='sruzen_access_granted'`).Scan(&grants); err != nil || grants != 1 {
		t.Fatal("a single grant must be audited once", grants, err)
	}
	accept(t, f, 2)
	session := newChat(t, f, 2)

	// Simulate an in-flight call in another API process by disabling the local
	// cancellation hook. The committed access transition must still win.
	f.moderation.SetSruZenAccessRevoked(nil)
	first := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		first <- sendChat(t, f, 2, session, "A fictional message", "aaaa1111-2222-4333-8444-555566667777")
	}()
	select {
	case <-provider.started:
	case <-time.After(5 * time.Second):
		close(provider.release)
		t.Fatal("provider not reached")
	}
	defer close(provider.release)
	if revoked := change(1, false); revoked.Code != http.StatusOK {
		t.Fatal(revoked.Code, revoked.Body.String())
	}
	historyPath := fmt.Sprintf("/api/v1/chat/sessions/%d/messages", session)
	for _, route := range []string{historyPath, "/api/v1/sruzen/consent", "/api/v1/chat/memory"} {
		response := f.request(t, 2, http.MethodGet, route, nil, "")
		if response.Code != http.StatusForbidden || !strings.Contains(response.Body.String(), "zen_access_required") {
			t.Fatalf("revoked route %s returned %d", route, response.Code)
		}
	}
	if granted := change(1, true); granted.Code != http.StatusOK {
		t.Fatal(granted.Code, granted.Body.String())
	}
	provider.release <- struct{}{}
	select {
	case response := <-first:
		if response.Code != http.StatusConflict || !strings.Contains(response.Body.String(), "zen_cancelled") {
			t.Fatal("revoked request completed after access was restored", response.Code, response.Body.String())
		}
	case <-time.After(5 * time.Second):
		t.Fatal("in-flight request did not finish")
	}

	if revoked := change(1, false); revoked.Code != http.StatusOK {
		t.Fatal(revoked.Code, revoked.Body.String())
	}
	deleted := f.request(t, 2, http.MethodDelete, "/api/v1/chat/memory", nil, "")
	if deleted.Code != http.StatusOK {
		t.Fatal("own data deletion blocked", deleted.Code, deleted.Body.String())
	}
	var retained bool
	if err := f.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM chat_sessions WHERE id=$1)`, session).Scan(&retained); err != nil || retained {
		t.Fatal("session should have been deleted", err)
	}
}

func TestSruZenExternalConsentAndProviderStatus(t *testing.T) {
	f := newZenFixture(t, TestProvider{})
	accept(t, f, 2)
	ctx := context.Background()
	external, err := NewOpenCodeProvider(OpenCodeGoBaseURL, "fixture", OpenCodeDeepSeekModel)
	if err != nil {
		t.Fatal(err)
	}
	f.service.provider = external
	state, err := f.service.Consent(ctx, 2)
	if err != nil || state.Accepted || state.RequiredVersion != externalConsentVersion {
		t.Fatal("existing local consent must not allow external generation", state, err)
	}
	response := send(t, f, 2, "A fictional message", "aaaa1111-2222-4333-8444-555566667777")
	if response.Code != http.StatusForbidden || !strings.Contains(response.Body.String(), "zen_consent_required") {
		t.Fatal("external send should require new consent", response.Code, response.Body.String())
	}

	if _, err := f.service.AcceptConsent(ctx, 2, externalConsentVersion); err != nil {
		t.Fatal(err)
	}
	external.client.Transport = providerTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != OpenCodeGoBaseURL+"/chat/completions" {
			t.Fatal("wrong provider route")
		}
		return providerResponse(http.StatusOK, `{"model":"deepseek-v4.1-flash","choices":[{"message":{"role":"assistant","content":"A reply generated for this message."},"finish_reason":"stop"}]}`), nil
	})
	session := newChat(t, f, 2)
	response = sendChat(t, f, 2, session, "I am thinking about tomorrow.", "55551111-2222-4333-8444-555566667777")
	reply, _ := messagePair(t, response)
	if reply.Text != "A reply generated for this message." {
		t.Fatal("chat returned something other than the provider's response", reply.Text)
	}
	if err := f.service.RevokeConsent(ctx, 2); err != nil {
		t.Fatal(err)
	}
	f.service.options.GenerationEnabled = false
	accept(t, f, 2)
	f.service.options.GenerationEnabled = true
	state, err = f.service.Consent(ctx, 2)
	if err != nil || state.Accepted {
		t.Fatal("local consent restored revoked external consent", state, err)
	}

	f.service.options.OpenCodeAPIKey = "fixture-value"
	f.service.options.AdminPreview = true
	path := "/api/v1/admin/sruzen/provider-status"
	if other := f.request(t, 2, http.MethodGet, path, nil, ""); other.Code != http.StatusForbidden {
		t.Fatal("provider configuration exposed to member", other.Code)
	}
	admin := f.request(t, 1, http.MethodGet, path, nil, "")
	if admin.Code != http.StatusOK || admin.Header().Get("Cache-Control") != "private, no-store" ||
		!strings.Contains(admin.Body.String(), `"key_configured":true`) || !strings.Contains(admin.Body.String(), `"check_enabled":false`) ||
		strings.Contains(admin.Body.String(), "fixture-value") {
		t.Fatal("provider status must distinguish a key from enablement", admin.Code, admin.Body.String())
	}
}
