package sruzen

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/danii1kq/srunal/internal/platform/postgres"
)

func TestDeepSeekCheckRequiresAdminAndAcceptsOnlyLanguage(t *testing.T) {
	fixture := newZenFixture(t, nil)
	fixture.service.options.AdminPreview = true
	path := "/api/v1/admin/sruzen/deepseek-check"
	valid := map[string]string{"language": "en"}
	if got := fixture.request(t, 2, http.MethodPost, path, valid, ""); got.Code != http.StatusForbidden {
		t.Fatalf("non-admin attempted provider check: %d", got.Code)
	}
	for _, check := range []struct {
		body   map[string]string
		status int
		code   string
	}{
		{map[string]string{"language": "en", "text": "Private chat"}, http.StatusBadRequest, "invalid_json"},
		{map[string]string{"language": "de"}, http.StatusBadRequest, "zen_invalid_language"},
		{valid, http.StatusServiceUnavailable, "zen_deepseek_key_missing"},
	} {
		response := fixture.request(t, 1, http.MethodPost, path, check.body, "")
		if response.Code != check.status || response.Header().Get("Cache-Control") != "private, no-store" ||
			!strings.Contains(response.Body.String(), check.code) {
			t.Fatalf("diagnostic response: %d %s", response.Code, response.Body)
		}
	}

	fixture.service.options.OpenCodeAPIKey = "fixture"
	fixture.service.options.OpenCodeBaseURL = OpenCodeGoBaseURL
	response := fixture.request(t, 1, http.MethodPost, path, valid, "")
	if response.Code != http.StatusServiceUnavailable || !strings.Contains(response.Body.String(), "zen_deepseek_disabled") {
		t.Fatalf("diagnostic ran without approval: %d %s", response.Code, response.Body)
	}
	var count int
	if err := fixture.pool.QueryRow(context.Background(), `SELECT count(*) FROM sruzen_deepseek_checks`).Scan(&count); err != nil || count != 0 {
		t.Fatal("failed preflight consumed daily budget", count, err)
	}

	for user, expected := range map[int]bool{1: true, 2: false} {
		response := fixture.request(t, user, http.MethodGet, "/api/v1/sruzen/consent", nil, "")
		if response.Code != http.StatusOK || strings.Contains(response.Body.String(), `"deepseek_check":true`) != expected {
			t.Fatalf("wrong diagnostic visibility for role: %d %s", response.Code, response.Body)
		}
	}
}

func TestDeepSeekCheckBudgetIsSharedAndResets(t *testing.T) {
	fixture := newZenFixture(t, nil)
	ctx := context.Background()
	config := fixture.pool.Config()
	config.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, `SET ROLE srunal_zen_app`)
		return err
	}
	restricted, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(restricted.Close)
	service := &Service{pool: &postgres.Pool{Pool: restricted}}
	var allowed atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 24; i++ {
		wg.Go(func() {
			ok, err := service.reserveDeepSeekCheck(ctx)
			if err != nil {
				t.Error(err)
			} else if ok {
				allowed.Add(1)
			}
		})
	}
	wg.Wait()
	if allowed.Load() != 20 {
		t.Fatalf("reserved %d requests, expected 20", allowed.Load())
	}
	if _, err := fixture.pool.Exec(ctx, `UPDATE sruzen_deepseek_checks SET day_utc=day_utc-1`); err != nil {
		t.Fatal(err)
	}
	ok, err := service.reserveDeepSeekCheck(ctx)
	if err != nil || !ok {
		t.Fatal("next UTC day did not reset budget", err)
	}
}
