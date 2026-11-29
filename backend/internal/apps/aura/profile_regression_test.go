package aura

import (
	"context"
	"testing"
	"time"
)

func TestAuraClassReplayDoesNotChargeAndRunLocksInventory(t *testing.T) {
	pool, request := auraHTTPFixture(t)
	ctx := context.Background()
	readRaidView(t, request("GET", "/api/v1/aura", nil, 1))
	if _, err := pool.Exec(ctx, `UPDATE aura_players SET aura=1000,stat_points=2 WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	first := request("POST", "/api/v1/aura/class", map[string]string{"class": "strategist"}, 1)
	if first.Code != 200 {
		t.Fatal(first.Code, first.Body.String())
	}
	if _, err := pool.Exec(ctx, `UPDATE aura_players SET aura=1000 WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	second := request("POST", "/api/v1/aura/class", map[string]string{"class": "strategist"}, 1)
	if second.Code != 200 {
		t.Fatal(second.Code, second.Body.String())
	}
	var aura int64
	if err := pool.QueryRow(ctx, `SELECT aura FROM aura_players WHERE user_id=1`).Scan(&aura); err != nil || aura != 1000 {
		t.Fatal("same class replay charged aura", aura, err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO aura_relics(user_id,relic_key,rank)VALUES(1,'rusty_blade','E')`); err != nil {
		t.Fatal(err)
	}
	readRaidView(t, request("POST", "/api/v1/aura/start", map[string]string{"kind": "gate", "dungeon": "crypt"}, 1))
	if current := readRaidView(t, request("GET", "/api/v1/aura", nil, 1)); current.Player.Session == nil {
		t.Fatal("active run fixture missing")
	}
	checks := []struct {
		path string
		body any
	}{
		{"/api/v1/aura/class", map[string]string{"class": "berserker"}},
		{"/api/v1/aura/relics/equip", map[string]string{"key": "rusty_blade", "slot": "weapon"}},
		{"/api/v1/aura/stats", map[string]string{"stat": "str"}},
		{"/api/v1/aura/relics/upgrade", map[string]string{"key": "rusty_blade"}},
		{"/api/v1/aura/relics/craft", map[string]string{"key": "rusty_blade"}},
	}
	for _, check := range checks {
		if response := request("POST", check.path, check.body, 1); response.Code != 400 {
			t.Fatalf("%s during run: %d %s", check.path, response.Code, response.Body.String())
		}
	}
	if err := pool.QueryRow(ctx, `SELECT aura FROM aura_players WHERE user_id=1`).Scan(&aura); err != nil || aura != 1000 {
		t.Fatal("run-locked mutation changed aura", aura, err)
	}
	var points int
	if err := pool.QueryRow(ctx, `SELECT stat_points FROM aura_players WHERE user_id=1`).Scan(&points); err != nil || points != 2 {
		t.Fatal("run-locked mutation changed stat points", points, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE aura_players SET session=jsonb_set(session,'{expires_at}',to_jsonb($1::text)) WHERE user_id=1`, time.Now().Add(-time.Minute).Format(time.RFC3339)); err != nil {
		t.Fatal(err)
	}
	if response := request("POST", "/api/v1/aura/class", map[string]string{"class": "berserker"}, 1); response.Code != 200 {
		t.Fatal("expired run still locks class", response.Code, response.Body.String())
	}
}
