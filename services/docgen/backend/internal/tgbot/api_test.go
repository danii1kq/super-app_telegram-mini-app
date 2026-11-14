package tgbot

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

type errorTransport struct{}

func (errorTransport) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, context.DeadlineExceeded
}

func TestTransportErrorsDoNotDiscloseBotToken(t *testing.T) {
	client := newClient("123456:fake-secret-token")
	client.http.Transport = errorTransport{}
	err := client.call(context.Background(), "getMe", map[string]any{}, nil)
	if err == nil || strings.Contains(err.Error(), client.token) {
		t.Fatalf("token leaked in transport error: %v", err)
	}
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("underlying error classification was lost: %v", err)
	}
	var requestErr *url.Error
	if !errors.As(err, &requestErr) || strings.Contains(requestErr.URL, client.token) {
		t.Fatalf("wrapped URL still contains token: %v", err)
	}
}
