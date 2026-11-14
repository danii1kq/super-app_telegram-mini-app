package doc

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestVerifiedOrderForwardsSignedIdentityAndRejectsForeignOrder(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Telegram-Init-Data") != "signed-owner" || r.Header.Get("Authorization") != "" {
			t.Error("wrong identity")
		}
		if r.URL.Path != "/api/orders/SN-1" {
			w.WriteHeader(404)
			return
		}
		w.Write([]byte(`{"number":"SN-1","status":"completed","topics":"Owned topic","amount":500,"createdAt":"2026-11-15T00:00:00Z","resultFile":{"url":"/file"}}`))
	}))
	defer upstream.Close()
	client := NewClient(upstream.URL, "unused-server-token")
	order, err := client.VerifiedOrder(context.Background(), "signed-owner", "SN-1")
	if err != nil || order.Amount != "50000" || order.Title != "Owned topic" || !order.HasResult {
		t.Fatal(order, err)
	}
	if _, err = client.VerifiedOrder(context.Background(), "signed-owner", "SN-2"); err == nil {
		t.Fatal("foreign order accepted")
	}
	if _, err = client.VerifiedOrder(context.Background(), "", "SN-1"); err == nil {
		t.Fatal("unsigned caller accepted")
	}
}
