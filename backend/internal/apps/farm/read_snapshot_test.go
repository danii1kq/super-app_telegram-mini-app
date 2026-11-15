package farm

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func exerciseFarmReadSnapshots(t *testing.T, pool *pgxpool.Pool, request func(string, string, string, int) *httptest.ResponseRecorder, readState func(*httptest.ResponseRecorder) State) {
	t.Helper()
	ctx := context.Background()
	store := func(t *testing.T, id string, started time.Time, bust int) {
		t.Helper()
		state := initialState(time.Now().UTC())
		state.Coins = 9000
		state.GameHistory = nil
		state.GameRequests = []string{gameRequest(900)}
		state.Crash = &CrashRound{ID: id, Stake: 1000, StartedAt: started, Status: "running", BustBP: bust, ReturnPercent: crashReturnPercent}
		encoded, err := json.Marshal(state)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, `UPDATE farm_players SET state=$2 WHERE user_id=$1`, 1, encoded); err != nil {
			t.Fatal(err)
		}
	}
	persisted := func(t *testing.T) State {
		t.Helper()
		var raw []byte
		if err := pool.QueryRow(ctx, `SELECT state FROM farm_players WHERE user_id=1`).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		var state State
		if err := json.Unmarshal(raw, &state); err != nil {
			t.Fatal(err)
		}
		return state
	}

	t.Run("active snapshot does not wait for a row write lock", func(t *testing.T) {
		store(t, "snapshot-read", time.Now().UTC(), 5000)
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		var raw []byte
		if err = tx.QueryRow(ctx, `SELECT state FROM farm_players WHERE user_id=1 FOR UPDATE`).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		responses := make(chan *httptest.ResponseRecorder, 1)
		go func() { responses <- request("GET", "/api/v1/farm", "", 1) }()
		select {
		case response := <-responses:
			state := readState(response)
			if state.Coins != 9000 || state.Crash == nil || state.Crash.Status != "running" || state.Crash.BustBP != 0 || len(state.GameRequests) != 0 {
				t.Fatal("read-only snapshot changed or exposed private game state")
			}
		case <-time.After(3 * time.Second):
			_ = tx.Rollback(ctx)
			<-responses
			t.Fatal("unchanged snapshot waited for the player's row write lock")
		}
		if err = tx.Rollback(ctx); err != nil {
			t.Fatal(err)
		}
		state := persisted(t)
		if state.Crash == nil || state.Crash.BustBP != 5000 || len(state.GameRequests) != 1 || len(state.GameHistory) != 0 {
			t.Fatal("snapshot redaction modified the persisted state")
		}
	})

	t.Run("reads racing cashout credit the round once", func(t *testing.T) {
		const roundID = "snapshot-cashout"
		store(t, roundID, time.Now().UTC(), 5000)
		type result struct {
			cashout  bool
			response *httptest.ResponseRecorder
		}
		results := make(chan result, 16)
		start := make(chan struct{})
		for i := 0; i < 8; i++ {
			go func() {
				<-start
				results <- result{response: request("GET", "/api/v1/farm", "", 1)}
			}()
			go func(n int) {
				<-start
				body := fmt.Sprintf(`{"kind":"crash_cashout","item":%q,"request_id":%q}`, roundID, gameRequest(2000+n))
				results <- result{cashout: true, response: request("POST", "/api/v1/farm/actions", body, 1)}
			}(i)
		}
		close(start)
		successfulCashouts := 0
		for i := 0; i < 16; i++ {
			result := <-results
			if result.cashout && result.response.Code == 200 {
				successfulCashouts++
			} else if result.response.Code != 200 && (!result.cashout || result.response.Code != 400) {
				t.Errorf("concurrent request HTTP %d: %s", result.response.Code, result.response.Body)
			}
		}
		if successfulCashouts != 1 {
			t.Fatalf("successful cashouts: %d, want one", successfulCashouts)
		}
		state := persisted(t)
		if state.Crash == nil || state.Crash.Status != "cashed" || state.Crash.Payout < 1000 || state.Coins != 9000+state.Crash.Payout || len(state.GameHistory) != 1 || state.GameHistory[0].ID != roundID {
			t.Fatal("concurrent snapshot or cashout lost or duplicated settlement")
		}
		repeated := readState(request("GET", "/api/v1/farm", "", 1))
		if repeated.Coins != state.Coins || len(repeated.GameHistory) != 1 {
			t.Fatal("repeated snapshot changed a settled round")
		}
	})

	for _, test := range []struct {
		name, status string
		bust, payout int
	}{
		{name: "automatic cashout", status: "cashed", bust: 5000, payout: 10000},
		{name: "busted round", status: "busted", bust: 100, payout: 0},
	} {
		t.Run("concurrent reads settle "+test.name+" once", func(t *testing.T) {
			store(t, test.name, time.Now().UTC().Add(-40*time.Second), test.bust)
			responses := make(chan *httptest.ResponseRecorder, 12)
			start := make(chan struct{})
			for i := 0; i < 12; i++ {
				go func() {
					<-start
					responses <- request("GET", "/api/v1/farm", "", 1)
				}()
			}
			close(start)
			for i := 0; i < 12; i++ {
				response := <-responses
				if response.Code != 200 {
					t.Errorf("settlement snapshot HTTP %d: %s", response.Code, response.Body)
				}
			}
			state := persisted(t)
			if state.Crash == nil || state.Crash.Status != test.status || state.Crash.Payout != test.payout || state.Coins != 9000+test.payout || len(state.GameHistory) != 1 || state.GameHistory[0].ID != test.name {
				t.Fatal("concurrent reads failed to persist exactly one settlement")
			}
			repeated := readState(request("GET", "/api/v1/farm", "", 1))
			if repeated.Coins != state.Coins || len(repeated.GameHistory) != 1 {
				t.Fatal("settled round was credited again")
			}
		})
	}
}
