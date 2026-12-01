package sruzen

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

const chatSessionsPath = "/api/v1/chat/sessions"

func newChat(t *testing.T, fixture *zenFixture, user int) int64 {
	t.Helper()
	response := fixture.request(t, user, http.MethodPost, chatSessionsPath, map[string]string{"title": "Check in"}, "")
	var body struct {
		Session chatSession `json:"session"`
	}
	if response.Code != http.StatusCreated || json.Unmarshal(response.Body.Bytes(), &body) != nil || body.Session.ID <= 0 {
		t.Fatal(response.Code, response.Body.String())
	}
	return body.Session.ID
}

func sendChat(t *testing.T, fixture *zenFixture, user int, session int64, text, key string) *httptest.ResponseRecorder {
	t.Helper()
	return fixture.request(t, user, http.MethodPost, "/api/v1/chat",
		map[string]string{"session_id": strconv.FormatInt(session, 10), "text": text, "language": "en"}, key)
}

func TestChatHTTPIsolationAndIdempotency(t *testing.T) {
	provider := &recordingProvider{}
	fixture := newZenFixture(t, provider)
	response := httptest.NewRecorder()
	fixture.mux.ServeHTTP(response, httptest.NewRequest(http.MethodGet, chatSessionsPath, nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatal("unauthenticated request", response.Code)
	}
	if response := fixture.request(t, 2, http.MethodGet, chatSessionsPath, nil, ""); response.Code != http.StatusForbidden {
		t.Fatal("sessions read without consent", response.Code)
	}
	accept(t, fixture, 2)
	accept(t, fixture, 3)

	session := newChat(t, fixture, 2)
	path := fmt.Sprintf("%s/%d", chatSessionsPath, session)
	historyPath := path + "/messages"
	const requestID = "c7b65f45-7793-4007-afec-a83919c4a771"
	const text = "A fictional busy day"
	response = sendChat(t, fixture, 2, session, text, requestID)
	firstReply, firstMessage := messagePair(t, response)
	retryReply, retryMessage := messagePair(t, sendChat(t, fixture, 2, session, text, requestID))
	if firstReply.ID != retryReply.ID || firstMessage.ID != retryMessage.ID || len(provider.requests) != 1 {
		t.Fatal("retry did not reuse the existing message pair")
	}

	response = sendChat(t, fixture, 2, session, "Different input", requestID)
	if response.Code != http.StatusConflict || len(provider.requests) != 1 {
		t.Fatal("same key accepted different input", response.Code)
	}
	response = fixture.request(t, 2, http.MethodPost, "/api/v1/chat", map[string]string{
		"session_id": strconv.FormatInt(session, 10), "text": text, "language": "en", "role": "system", "user_id": "3",
	}, "5ff09ca2-043b-4891-86b8-68b72e05188c")
	if response.Code != http.StatusBadRequest || len(provider.requests) != 1 {
		t.Fatal("client-supplied identity or role accepted", response.Code)
	}

	for _, check := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, historyPath},
		{http.MethodDelete, path},
	} {
		response = fixture.request(t, 3, check.method, check.path, nil, "")
		if response.Code != http.StatusNotFound || strings.Contains(response.Body.String(), text) {
			t.Fatal("another account accessed the chat", check.method, response.Code)
		}
	}
	response = sendChat(t, fixture, 3, session, "Cross-account attempt", "8df17eaf-4ef6-4496-8e59-ec886249af42")
	if response.Code != http.StatusNotFound || len(provider.requests) != 1 {
		t.Fatal("another account sent a message to the chat", response.Code)
	}
	response = fixture.request(t, 3, http.MethodGet, chatSessionsPath, nil, "")
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"sessions":[]`) {
		t.Fatal("another account listed a private chat", response.Code, response.Body.String())
	}
	response = fixture.request(t, 2, http.MethodGet, historyPath, nil, "")
	if response.Code != http.StatusOK || response.Header().Get("Cache-Control") != "private, no-store" ||
		!strings.Contains(response.Body.String(), text) {
		t.Fatal("owner could not read private history", response.Code, response.Body.String())
	}
}

func TestChatHTTPNinetyDayInactivity(t *testing.T) {
	fixture := newZenFixture(t, TestProvider{})
	accept(t, fixture, 2)
	session := newChat(t, fixture, 2)
	const text = "An example worth revisiting"
	messagePair(t, sendChat(t, fixture, 2, session, text, "14df0ac2-8f95-45f8-aafe-3a27ad304d49"))
	ctx := context.Background()
	path := fmt.Sprintf("%s/%d/messages", chatSessionsPath, session)

	for _, age := range []int{8, 89, 90} {
		if _, err := fixture.pool.Exec(ctx, `UPDATE chat_sessions SET created_at=now()-make_interval(days=>$2),
			updated_at=now()-make_interval(days=>$2) WHERE id=$1`, session, age); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.pool.Exec(ctx, `UPDATE chat_messages SET created_at=now()-make_interval(days=>$2)
			WHERE session_id=$1`, session, age); err != nil {
			t.Fatal(err)
		}
		response := fixture.request(t, 2, http.MethodGet, path, nil, "")
		if age < 90 {
			if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), text) {
				t.Fatalf("history missing at %d days: %d %s", age, response.Code, response.Body.String())
			}
		} else if response.Code != http.StatusNotFound || strings.Contains(response.Body.String(), text) {
			t.Fatal("expired history remains visible", response.Code, response.Body.String())
		}
	}
	if err := fixture.service.CleanupExpired(ctx); err != nil {
		t.Fatal(err)
	}
	var sessions, messages int
	err := fixture.pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM chat_sessions WHERE id=$1),
		(SELECT count(*) FROM chat_messages WHERE session_id=$1)`, session).Scan(&sessions, &messages)
	if err != nil || sessions != 0 || messages != 0 {
		t.Fatal("expiry did not delete the session and its messages", sessions, messages, err)
	}
}

func TestChatHTTPCrisisStaysLocalAndDisabledChatDoesNotPretendToGenerate(t *testing.T) {
	provider := &recordingProvider{}
	fixture := newZenFixture(t, provider)
	accept(t, fixture, 1)
	accept(t, fixture, 2)
	memberSession := newChat(t, fixture, 2)
	response := sendChat(t, fixture, 2, memberSession, "I want to die", "035ceae7-618d-4bd5-975d-efae66548a1f")
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"isCrisis":true`) || len(provider.requests) != 0 {
		t.Fatal("crisis was not intercepted locally", response.Code, len(provider.requests))
	}

	fixture.service.options.GenerationEnabled = false
	fixture.service.options.AdminPreview = true
	memberSession = newChat(t, fixture, 2)
	response = sendChat(t, fixture, 2, memberSession, "An ordinary day", "e084e23e-c40a-4284-9b82-8b7d348665b4")
	if response.Code != http.StatusServiceUnavailable || len(provider.requests) != 0 {
		t.Fatal("ordinary account accessed admin preview", response.Code)
	}
	adminSession := newChat(t, fixture, 1)
	response = sendChat(t, fixture, 1, adminSession, "An ordinary day", "432e9892-cebb-447e-82fa-16420e52e103")
	if response.Code != http.StatusServiceUnavailable || len(provider.requests) != 0 ||
		!strings.Contains(response.Body.String(), "zen_model_unavailable") {
		t.Fatal("admin chat should not return a template answer when generation is off", response.Code)
	}
}
