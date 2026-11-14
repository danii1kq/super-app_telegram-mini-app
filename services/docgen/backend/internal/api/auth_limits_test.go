package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAdminLoginLimitsRotatingHandlesBeforeStoreAccess(t *testing.T) {
	server := testServer(t)
	server.cfg.LoginMaxAttempts = 2
	server.cfg.LoginLockout = time.Minute
	// Invalid bodies avoid a DB dependency while proving the IP bucket is
	// charged before input/account lookup and cannot be bypassed with handles.
	for i, body := range []string{"{", "[", "{}"} {
		request := httptest.NewRequest(http.MethodPost, "/api/admin/auth/login", strings.NewReader(body))
		request.RemoteAddr = "192.0.2.1:12345"
		recorder := httptest.NewRecorder()
		server.handleAdminLogin(recorder, request)
		if i == 2 && recorder.Code != http.StatusTooManyRequests {
			t.Fatalf("login request after limit = %d, want 429", recorder.Code)
		}
	}
}

func TestReviewSubmissionRequiresIdentity(t *testing.T) {
	server := testServer(t)
	server.cfg.ReviewPerHour = 10
	request := httptest.NewRequest(http.MethodPost, "/api/reviews", strings.NewReader("{}"))
	recorder := httptest.NewRecorder()
	server.handleAddReview(recorder, request)
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous review status = %d, want 401", recorder.Code)
	}
}
