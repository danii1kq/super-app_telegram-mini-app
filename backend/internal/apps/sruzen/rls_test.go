package sruzen

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/postgres"
)

func TestChatRuntimeRoleIsolationAndRetention(t *testing.T) {
	ctx := context.Background()
	fixture := newZenFixture(t, TestProvider{})
	config := fixture.pool.Config()
	// One connection forces both users and actorless queries to use the same
	// PostgreSQL session. SET ROLE tests exactly the production login grants.
	config.MaxConns = 1
	config.MinConns = 0
	config.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, `SET ROLE srunal_zen_app`)
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	service, err := NewService(&postgres.Pool{Pool: pool}, fixture.cipher, Options{GenerationEnabled: true, Provider: TestProvider{}})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	handler := NewHandler(service, auth.NewService(&postgres.Pool{Pool: fixture.pool}, nil, fixture.cipher, time.Hour))
	handler.Register(mux)
	handler.RegisterReports(mux)
	fixture.mux = mux
	accept(t, fixture, 2)
	accept(t, fixture, 3)

	created := fixture.request(t, 2, http.MethodPost, "/api/v1/chat/sessions", map[string]string{"title": "Private chat"}, "")
	var payload struct {
		Session chatSession `json:"session"`
	}
	if created.Code != http.StatusCreated || json.Unmarshal(created.Body.Bytes(), &payload) != nil || payload.Session.ID == 0 {
		t.Fatalf("create chat: %d %s", created.Code, created.Body)
	}
	id := strconv.FormatInt(payload.Session.ID, 10)
	chat := "/api/v1/chat/sessions/" + id
	const message = "I prefer short replies."
	sent := fixture.request(t, 2, http.MethodPost, "/api/v1/chat", map[string]string{
		"session_id": id, "text": message, "language": "en",
	}, "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee")
	if sent.Code != http.StatusOK {
		t.Fatalf("send: %d %s", sent.Code, sent.Body)
	}
	enabled := fixture.request(t, 2, http.MethodPatch, "/api/v1/chat/memory", map[string]string{"action": "enable"}, "")
	if enabled.Code != http.StatusOK {
		t.Fatalf("enable memory: %d %s", enabled.Code, enabled.Body)
	}

	for _, method := range []string{http.MethodGet, http.MethodDelete} {
		path := chat
		if method == http.MethodGet {
			path += "/messages"
		}
		response := fixture.request(t, 3, method, path, nil, "")
		if response.Code != http.StatusNotFound {
			t.Fatalf("foreign %s: %d %s", method, response.Code, response.Body)
		}
	}

	var users, messages, memories int
	if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM chat_sessions),
		(SELECT count(*) FROM chat_messages), (SELECT count(*) FROM user_memory)`).Scan(&users, &messages, &memories); err != nil {
		t.Fatal(err)
	}
	if users != 0 || messages != 0 || memories != 0 {
		t.Fatalf("restricted connection retained actor: sessions=%d messages=%d memories=%d", users, messages, memories)
	}

	if _, err := fixture.pool.Exec(ctx, `UPDATE chat_sessions SET created_at=now()-interval '8 days',
		updated_at=now()-interval '8 days' WHERE id=$1`, payload.Session.ID); err != nil {
		t.Fatal(err)
	}
	history := fixture.request(t, 2, http.MethodGet, chat+"/messages", nil, "")
	if history.Code != http.StatusOK || !strings.Contains(history.Body.String(), message) {
		t.Fatalf("history after a week: %d %s", history.Code, history.Body)
	}

	if _, err := fixture.pool.Exec(ctx, `UPDATE chat_sessions SET updated_at=now()-interval '90 days' WHERE id=$1`, payload.Session.ID); err != nil {
		t.Fatal(err)
	}
	if err := service.CleanupExpired(ctx); err != nil {
		t.Fatal(err)
	}
	var remains bool
	if err := fixture.pool.QueryRow(ctx, `SELECT EXISTS (SELECT FROM chat_messages WHERE session_id=$1)`, payload.Session.ID).Scan(&remains); err != nil || remains {
		t.Fatalf("expired chat kept messages: %t, %v", remains, err)
	}
}
