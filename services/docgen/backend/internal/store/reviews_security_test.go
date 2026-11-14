package store_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/srunal/srunal-go/internal/api"
	"github.com/srunal/srunal-go/internal/domain"
	"github.com/srunal/srunal-go/internal/service"
	"github.com/srunal/srunal-go/internal/store"
)

func TestPublicReviewRouteOnlyReturnsPublished(t *testing.T) {
	svc, ctx := testService(t)
	seedDemo(t, svc, ctx)
	if _, err := svc.Store.Pool().Exec(ctx, "delete from reviews"); err != nil {
		t.Fatal(err)
	}
	for _, status := range []string{domain.ReviewPending, domain.ReviewRejected, domain.ReviewPublished} {
		order, err := svc.CreateOrder(ctx, form(""), "", nil)
		if err != nil {
			t.Fatal(err)
		}
		review, err := svc.Store.CreateReview(ctx, domain.Review{ID: status, OrderNumber: order.Number, Author: "test",
			Product: domain.ProductEssay, Rating: 5, Text: status})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := svc.Store.UpdateReviewStatus(ctx, review.ID, status, "test"); err != nil {
			t.Fatal(err)
		}
	}
	handler := api.New(svc, svc.Cfg, svc.Log).Handler()
	for _, query := range []string{"", "?status=", "?status=published", "?status=pending", "?status=rejected", "?status=bogus", "?status=pending&status=published"} {
		request := httptest.NewRequest(http.MethodGet, "/api/reviews"+query, nil)
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		var reviews []domain.Review
		if recorder.Code != http.StatusOK || json.Unmarshal(recorder.Body.Bytes(), &reviews) != nil {
			t.Fatalf("%s: unexpected response %d %s", query, recorder.Code, recorder.Body.String())
		}
		if len(reviews) != 1 || reviews[0].Status != domain.ReviewPublished {
			t.Fatalf("%s: moderation states exposed: %+v", query, reviews)
		}
	}
	// The moderation service retains all three states.
	if reviews, err := svc.ListReviews(ctx, "", 100, 0); err != nil || len(reviews) != 3 {
		t.Fatalf("moderation access changed: %+v, %v", reviews, err)
	}
}

func TestIdempotencyReplayRequiresSameOwner(t *testing.T) {
	svc, ctx := testService(t)
	seedDemo(t, svc, ctx)
	owner := &store.ClientSession{ChatID: 123}
	first, err := svc.CreateOrder(ctx, form(""), "shared-test-key", owner)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := svc.CreateOrder(ctx, form(""), "shared-test-key", owner)
	if err != nil || replay.Number != first.Number || replay.Token != first.Token {
		t.Fatalf("owner could not replay original result: %v", err)
	}
	for _, caller := range []*store.ClientSession{{ChatID: 456}, nil} {
		result, err := svc.CreateOrder(ctx, form(""), "shared-test-key", caller)
		var apiErr *service.APIError
		if result != nil || !errors.As(err, &apiErr) || apiErr.Status != 404 {
			t.Fatalf("idempotency key exposed a foreign order: result=%v error=%v", result != nil, err)
		}
	}
}

func TestReviewCanOnlyBeSubmittedByCompletedOrderOwner(t *testing.T) {
	svc, ctx := testService(t)
	seedDemo(t, svc, ctx)
	created, err := svc.CreateOrder(ctx, form(""), "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Store.Pool().Exec(ctx, "update orders set telegram_chat_id = 123 where number = $1", created.Number); err != nil {
		t.Fatal(err)
	}
	input := domain.ReviewInput{OrderNumber: created.Number, Author: "Test", Discipline: "CS-101", Product: domain.ProductEssay, Rating: 5, Text: "A sufficiently long review"}
	for _, chat := range []int64{456, 123} {
		if _, err := svc.AddReviewAsChat(ctx, input, chat); err == nil {
			t.Fatal("foreign or unfinished order accepted")
		}
	}
	if _, err := svc.Store.Pool().Exec(ctx, "update orders set status = 'completed' where number = $1", created.Number); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AddReviewAsChat(ctx, input, 456); err == nil {
		t.Fatal("foreign completed order accepted")
	} else {
		var apiErr *service.APIError
		if !errors.As(err, &apiErr) || apiErr.Status != 404 {
			t.Fatalf("foreign order existence exposed: %v", err)
		}
	}
	if _, err := svc.AddReviewAsChat(ctx, input, 123); err != nil {
		t.Fatal(err)
	}
}
