package aura

import (
	"context"
	"encoding/json"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

func TestPlayerViewRedactsWithoutChangingTheLoadedSession(t *testing.T) {
	now := time.Date(2026, 11, 15, 10, 0, 0, 0, time.UTC)
	data := row{Level: 1, Session: &Session{
		ExpiresAt: now.Add(time.Hour), Question: Question{Answer: 37},
		PendingEvent: plannedEvent(0, 1), Worn: []Relic{{Key: "secret-relic"}},
	}}
	view := playerView(data, now)
	if view.Session == nil || view.Session.Question.Answer != 0 || view.Session.PendingEvent != nil || view.Session.Worn != nil {
		t.Fatal("private combat data reached the player view")
	}
	if data.Session.Question.Answer != 37 || data.Session.PendingEvent == nil || len(data.Session.Worn) != 1 {
		t.Fatal("redaction changed the row reused by catalogs or future actions")
	}
	if playerView(data, now.Add(2*time.Hour)).Session != nil || data.Session == nil {
		t.Fatal("expired session handling changed or mutated the loaded row")
	}
}

type snapshotQueryCounter struct{ queries atomic.Int64 }

func (counter *snapshotQueryCounter) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	if strings.Contains(data.SQL, "aura_players") || strings.Contains(data.SQL, "aura_relics") {
		counter.queries.Add(1)
	}
	return ctx
}

func (*snapshotQueryCounter) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func TestAuraHTTPStateLoadsPlayerOnceAndKeepsPrivateSession(t *testing.T) {
	counter := &snapshotQueryCounter{}
	pool, request := auraHTTPFixtureWithTracer(t, counter)
	if response := request("POST", "/api/v1/aura/start", map[string]string{"kind": "gate", "dungeon": "crypt"}, 1); response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	ctx := context.Background()
	var raw []byte
	if err := pool.QueryRow(ctx, `SELECT session FROM aura_players WHERE user_id=1`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var stored Session
	if err := json.Unmarshal(raw, &stored); err != nil {
		t.Fatal(err)
	}
	stored.Question.Answer = 37
	stored.PendingEvent = plannedEvent(0, 1)
	stored.Worn = []Relic{{Key: "secret-relic"}}
	encoded, err := sessionJSON(&stored)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `UPDATE aura_players SET session=$1 WHERE user_id=1`, encoded); err != nil {
		t.Fatal(err)
	}
	counter.queries.Store(0)
	response := request("GET", "/api/v1/aura", nil, 1)
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	if count := counter.queries.Load(); count > 3 {
		t.Fatalf("player was loaded repeatedly: %d game queries", count)
	}
	var result struct {
		Player Player `json:"player"`
	}
	if err = json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Player.Session == nil || result.Player.Session.Question.Answer != 0 || result.Player.Session.PendingEvent != nil || result.Player.Session.Worn != nil {
		t.Fatal("state response exposed private session data")
	}
	if err = pool.QueryRow(ctx, `SELECT session FROM aura_players WHERE user_id=1`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &stored); err != nil {
		t.Fatal(err)
	}
	if stored.Question.Answer != 37 || stored.PendingEvent == nil || len(stored.Worn) != 1 {
		t.Fatal("state response erased the private combat snapshot")
	}
}
