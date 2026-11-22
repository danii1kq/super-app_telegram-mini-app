package moderation

import (
	"strings"
	"testing"
	"time"
)

func TestModeratorCannotResolveOwnAppeal(t *testing.T) {
	s, ctx, request := reportFixture(t)
	if err := s.Restrict(ctx, 40, 30, "mute", "Mute reason", time.Hour); err != nil {
		t.Fatal(err)
	}
	items, _, err := s.history(ctx, 30, "penalties", decisionCursor{})
	if err != nil || len(items) != 1 {
		t.Fatal(items, err)
	}
	id, err := s.submitAppeal(ctx, 30, appealInput{Source: "restriction", DecisionID: items[0].ID, Body: "My appeal"}, false)
	if err != nil {
		t.Fatal(err)
	}
	if w := request("POST", "/api/v1/mod/appeals/"+id+"/resolve", `{"state":"accepted","reply":"Lift"}`, 30); w.Code != 403 {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestAppealRestoresExactDecision(t *testing.T) {
	s, ctx, request := reportFixture(t)
	if err := s.HideTarget(ctx, 30, "post", 50, "Hide reason"); err != nil {
		t.Fatal(err)
	}
	items, _, err := s.history(ctx, 20, "hidden", decisionCursor{})
	if err != nil || len(items) != 1 {
		t.Fatal(items, err)
	}
	input := appealInput{Source: "action", DecisionID: items[0].ID, Body: "Please check again"}
	if _, err := s.submitAppeal(ctx, 10, input, false); status(err) != 404 {
		t.Fatal("foreign appeal accepted", err)
	}
	type result struct {
		id  string
		err error
	}
	out := make(chan result, 2)
	for range 2 {
		go func() {
			id, err := s.submitAppeal(ctx, 20, input, false)
			out <- result{id, err}
		}()
	}
	first, second := <-out, <-out
	if first.err != nil || second.err != nil || first.id == "" || first.id != second.id {
		t.Fatal(first, second)
	}
	route := "/api/v1/mod/appeals/" + first.id + "/resolve"
	if err := s.RestoreTarget(ctx, 30, "post", 50); err != nil {
		t.Fatal(err)
	}
	if err := s.HideTarget(ctx, 30, "post", 50, "A new reason"); err != nil {
		t.Fatal(err)
	}
	if w := request("POST", route, `{"state":"accepted","reply":"Checked"}`, 30); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	items, _, err = s.history(ctx, 20, "hidden", decisionCursor{})
	if err != nil || len(items) != 1 || items[0].Reason != "A new reason" {
		t.Fatal("new decision was changed", items, err)
	}
	event := "/api/v1/me/moderation/appeals?appeal_id=" + first.id
	if other := request("GET", event, "", 10); other.Code != 200 || strings.Contains(other.Body.String(), "Please check again") {
		t.Fatal(other.Code, other.Body.String())
	}
	var notifications int
	if err = s.pool.QueryRow(ctx, `SELECT count(*) FROM user_activity WHERE user_id=20 AND kind='appeal_decision'`).Scan(&notifications); err != nil || notifications != 1 {
		t.Fatal(notifications, err)
	}
	w := request("GET", event, "", 20)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"state":"superseded"`) {
		t.Fatal(w.Code, w.Body.String())
	}
	input.DecisionID = items[0].ID
	newID, err := s.submitAppeal(ctx, 20, input, false)
	if err != nil {
		t.Fatal(err)
	}
	if w := request("POST", "/api/v1/mod/appeals/"+newID+"/resolve", `{"state":"accepted","reply":"Restored"}`, 30); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	items, _, err = s.history(ctx, 20, "hidden", decisionCursor{})
	if err != nil || len(items) != 0 {
		t.Fatal(items, err)
	}
}

func TestBanAppealRequiresAdmin(t *testing.T) {
	s, ctx, request := reportFixture(t)
	if err := s.Restrict(ctx, 40, 20, "ban", "Ban reason", 0); err != nil {
		t.Fatal(err)
	}
	items, _, err := s.history(ctx, 20, "ban", decisionCursor{})
	if err != nil || len(items) != 1 {
		t.Fatal(items, err)
	}
	id, err := s.submitAppeal(ctx, 20, appealInput{Source: "restriction", DecisionID: items[0].ID, Body: "Appeal"}, true)
	if err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/mod/appeals/" + id + "/resolve"
	body := `{"state":"accepted","reply":"Ban lifted"}`
	if w := request("POST", path, body, 30); w.Code != 404 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request("POST", path, body, 40); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var account string
	if err := s.pool.QueryRow(ctx, `SELECT status FROM users WHERE id=20`).Scan(&account); err != nil || account != "active" {
		t.Fatal(account, err)
	}
	if w := request("GET", "/api/v1/me/moderation?section=penalties", "", 20); w.Code != 401 {
		t.Fatal("old session survived", w.Code)
	}
}
