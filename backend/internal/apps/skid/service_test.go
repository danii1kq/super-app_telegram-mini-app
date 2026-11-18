package skid

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
)

func TestEligibleHonorsKnownDatesAndAllowsUnknownEnd(t *testing.T) {
	now := time.Date(2026, 11, 18, 18, 59, 59, 0, time.UTC)
	price := int64(49900)
	end := "2026-11-18"
	offer := Offer{ID: "one", Store: "small", Title: "Chocolate", Section: "sweets", Kind: "discount", Price: &price, EndsAt: &end}
	if !Eligible(offer, now) || Eligible(offer, now.Add(time.Second)) {
		t.Fatal("Almaty end-of-day boundary")
	}
	offer.EndsAt = nil
	if !Eligible(offer, now.Add(48*time.Hour)) {
		t.Fatal("unknown expiry was invented")
	}
	for _, change := range []func(*Offer){func(o *Offer) { o.Section = "invalid" }, func(o *Offer) { o.Price = nil }, func(o *Offer) { day := "2026-02-30"; o.EndsAt = &day }, func(o *Offer) { day := "2026-11-19"; o.StartsAt = &day }} {
		invalid := offer
		change(&invalid)
		if Eligible(invalid, now) {
			t.Fatalf("invalid offer accepted: %+v", invalid)
		}
	}
	if eventKey(offer) == eventKey(Offer{ID: offer.ID, Title: offer.Title}) {
		t.Fatal("changed prices must have a different key")
	}
	before := eventKey(offer)
	offer.VerifiedAt = &now
	if eventKey(offer) != before {
		t.Fatal("verification alone must not trigger a new digest")
	}
}

func TestSubscriptionRoutesRequireAuthentication(t *testing.T) {
	mux := http.NewServeMux()
	NewHandler(NewService(nil, nil, ""), auth.NewService(nil, nil, nil, time.Hour)).Register(mux)
	for _, method := range []string{"GET", "PUT"} {
		path := "/api/v1/skid/subscriptions"
		if method == "PUT" {
			path += "/sweets"
		}
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, httptest.NewRequest(method, path, nil))
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("%s: %d", method, response.Code)
		}
	}
	if err := NewService(nil, nil, "").SetSubscription(context.Background(), 1, "wrong", true); err == nil {
		t.Fatal("unknown section accepted")
	}
	for _, route := range [][2]string{{"GET", "/api/v1/skid/watches"}, {"PUT", "/api/v1/skid/watches/test"}, {"DELETE", "/api/v1/skid/watches/test"}, {"GET", "/api/v1/skid/offers/test/history"}} {
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, httptest.NewRequest(route[0], route[1], nil))
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("%s: %d", route, response.Code)
		}
	}
}
