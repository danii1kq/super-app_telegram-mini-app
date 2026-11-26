package day

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

func TestParseForward(t *testing.T) {
	now := time.Date(2026, 11, 26, 15, 0, 0, 0, time.FixedZone("Almaty", 5*60*60))
	for _, tt := range []struct {
		text, day, clock, start string
	}{
		{"Встреча в пятницу в 14:30", "2026-11-27", "14:30", "2026-11-27T14:30:00+05:00"},
		{"Ертең сабақ 9:15", "2026-11-27", "09:15", "2026-11-27T09:15:00+05:00"},
		{"Meet tomorrow", "2026-11-27", "", ""},
		{"Call 06.12.2026", "2026-12-06", "", ""},
		{"Call 06.12 2026-12-08 at 20:15", "", "20:15", ""},
		{"Call 2026-12-08 at 15:00 or 16:00", "2026-12-08", "", ""},
		{"Call 29.02", "", "", ""},
	} {
		draft := parseForward(tt.text, now)
		if draft.Date != tt.day || draft.Time != tt.clock || draft.StartsAt != tt.start {
			t.Errorf("%q: %+v", tt.text, draft)
		}
	}
}

func TestForwardDraftCanOnlyBeConsumedOnceByItsOwner(t *testing.T) {
	s := importTestService(t)
	ctx := context.Background()
	key := base64.StdEncoding.EncodeToString(make([]byte, 32))
	var err error
	s.content, err = secure.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	index, err := secure.NewLookupIndex(key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.pool.Exec(ctx, `ALTER TABLE users ADD COLUMN telegram_id_lookup text;
	 CREATE TABLE user_settings(user_id bigint PRIMARY KEY,lang text,timezone text);
	 INSERT INTO users(id,public_name,status) VALUES(2,'Other','active')`); err != nil {
		t.Fatal(err)
	}
	if _, err = s.pool.Exec(ctx, `UPDATE users SET telegram_id_lookup=$1 WHERE id=1`, index.Of("12345")); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"000033_day_builtin", "000068_day_forward_drafts"} {
		raw, err := os.ReadFile("../../../../db/migrations/" + name + ".up.sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	launch, _, err := s.SaveForward(ctx, index, 12345, 1, "About tomorrow", "en")
	if err != nil || !strings.HasPrefix(launch, forwardPrefix) {
		t.Fatalf("draft: %v", err)
	}
	if duplicate, _, err := s.SaveForward(ctx, index, 12345, 1, "About tomorrow", "en"); err != nil || duplicate != "" {
		t.Fatalf("duplicate Telegram update: %q, %v", duplicate, err)
	}
	input := CreateEventInput{Title: "Reviewed event", StartsAt: "2026-11-27T10:00:00Z",
		EndsAt: "2026-11-27T11:00:00Z", ForwardToken: strings.TrimPrefix(launch, forwardPrefix)}
	var response *httpapi.Error
	if _, err = s.Create(ctx, 2, "", input); !errors.As(err, &response) || response.Status != http.StatusNotFound {
		t.Fatalf("another user saved this draft: %v", err)
	}
	event, err := s.Create(ctx, 1, "", input)
	if err != nil || event.ID == "" {
		t.Fatalf("create: %v", err)
	}
	repeat, err := s.Create(ctx, 1, "", input)
	if err != nil || repeat.ID != event.ID {
		t.Fatalf("retry produced another event: %q, %v", repeat.ID, err)
	}
	var sealed []byte
	if err = s.pool.QueryRow(ctx, `SELECT draft_sealed FROM day_forward_drafts`).Scan(&sealed); err != nil || sealed != nil {
		t.Fatalf("draft retained after saving: %v", err)
	}
}
