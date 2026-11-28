package day

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/secure"
)

func TestNativeWindowBoundsEventsByMaximumDuration(t *testing.T) {
	base := importTestService(t)
	ctx := context.Background()
	migration, err := os.ReadFile("../../../../db/migrations/000033_day_builtin.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = base.pool.Exec(ctx, string(migration)); err != nil {
		t.Fatal(err)
	}
	// This fixture isolates the SQL window, including legacy rows that predate the duration check.
	if _, err = base.pool.Exec(ctx, `ALTER TABLE day_events DROP CONSTRAINT day_events_check`); err != nil {
		t.Fatal(err)
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	s := NewService(base.pool, NewClient("", ""), cipher)
	from := time.Date(2026, 11, 15, 0, 0, 0, 0, time.UTC)
	to := from.Add(24 * time.Hour)
	fixtures := []struct {
		name     string
		startsAt time.Time
		endsAt   time.Time
		inWindow bool
	}{
		{name: "lower bound", startsAt: from.Add(-30 * 24 * time.Hour), endsAt: from.Add(time.Minute), inWindow: true},
		{name: "before lower bound", startsAt: from.Add(-30*24*time.Hour - time.Second), endsAt: from.Add(time.Minute), inWindow: false},
		{name: "ends at from", startsAt: from.Add(-time.Hour), endsAt: from, inWindow: false},
		{name: "overlaps from", startsAt: from.Add(-time.Hour), endsAt: from.Add(time.Minute), inWindow: true},
		{name: "inside", startsAt: from.Add(time.Hour), endsAt: from.Add(2 * time.Hour), inWindow: true},
		{name: "starts before to", startsAt: to.Add(-time.Second), endsAt: to.Add(time.Hour), inWindow: true},
		{name: "starts at to", startsAt: to, endsAt: to.Add(time.Hour), inWindow: false},
	}
	for i, fixture := range fixtures {
		input := CreateEventInput{Title: fixture.name, StartsAt: fixture.startsAt.Format(time.RFC3339), EndsAt: fixture.endsAt.Format(time.RFC3339)}
		sealed, err := s.sealNative(1, int64(i+1), input)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = s.pool.Exec(ctx, `INSERT INTO day_events(id,user_id,details_sealed,key_id,starts_at,ends_at,all_day) OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4,$5,$6,false)`, i+1, 1, sealed.Ciphertext, sealed.KeyID, fixture.startsAt, fixture.endsAt); err != nil {
			t.Fatal(err)
		}
	}
	items, err := s.nativeWindow(ctx, 1, from, to, 0)
	if err != nil {
		t.Fatal(err)
	}
	got := make(map[string]bool, len(items))
	for _, item := range items {
		got[item.Title] = true
	}
	for _, fixture := range fixtures {
		if got[fixture.name] != fixture.inWindow {
			t.Errorf("%s: in window = %v, want %v", fixture.name, got[fixture.name], fixture.inWindow)
		}
	}
	if len(items) != 4 {
		t.Fatalf("returned %d events, want 4: %s", len(items), fmt.Sprint(items))
	}
}

func TestBuiltinCalendarPersistsPrivateEventsAndChecksVersions(t *testing.T) {
	base := importTestService(t)
	ctx := context.Background()
	migration, err := os.ReadFile("../../../../db/migrations/000033_day_builtin.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = base.pool.Exec(ctx, string(migration)); err != nil {
		t.Fatal(err)
	}
	if _, err = base.pool.Exec(ctx, `INSERT INTO users VALUES(2,'Other user',NULL,'active')`); err != nil {
		t.Fatal(err)
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	s := NewService(base.pool, NewClient("", ""), cipher)
	if linked, err := s.Linked(ctx, 1); err != nil || !linked || !s.Builtin() {
		t.Fatal(linked, err)
	}
	input := CreateEventInput{Title: "Private appointment", Location: "Secret room", StartsAt: "2026-11-15T10:00:00Z", EndsAt: "2026-11-15T10:01:00Z"}
	event, err := s.Create(ctx, 1, "", input)
	if err != nil || event.Version != 1 || !event.Editable {
		t.Fatal(event, err)
	}
	id, _ := strconv.ParseInt(event.ID, 10, 64)
	var raw []byte
	if err = s.pool.QueryRow(ctx, `SELECT details_sealed FROM day_events WHERE id=$1`, id).Scan(&raw); err != nil || bytes.Contains(raw, []byte(input.Title)) || bytes.Contains(raw, []byte(input.Location)) {
		t.Fatal("plaintext calendar details", err)
	}
	reloaded := NewService(base.pool, NewClient("", ""), cipher)
	from, _ := time.Parse(time.RFC3339, "2026-11-15T00:00:00Z")
	items, err := reloaded.Window(ctx, 1, "", from, from.Add(24*time.Hour))
	if err != nil || len(items) != 1 || items[0].Title != input.Title {
		t.Fatal(items, err)
	}
	if _, err = s.Event(ctx, 2, "", id); err == nil {
		t.Fatal("another user read the event")
	}
	if _, err = s.Update(ctx, 2, "", id, 1, input); err == nil {
		t.Fatal("another user updated the event")
	}
	input.Location = ""
	var group sync.WaitGroup
	results := make(chan error, 2)
	for range 2 {
		group.Add(1)
		go func() { defer group.Done(); _, err := s.Update(ctx, 1, "", id, 1, input); results <- err }()
	}
	group.Wait()
	close(results)
	success := 0
	for err := range results {
		if err == nil {
			success++
		}
	}
	if success != 1 {
		t.Fatalf("concurrent updates succeeded %d times", success)
	}
	event, err = reloaded.Event(ctx, 1, "", id)
	if err != nil || event.Version != 2 || event.Location != "" {
		t.Fatal(event, err)
	}
	input.EndsAt = input.StartsAt
	if _, err = s.Create(ctx, 1, "", input); err == nil {
		t.Fatal("zero duration accepted")
	}
	if _, err = s.pool.Exec(ctx, `UPDATE day_events SET details_sealed=$2 WHERE id=$1`, id, []byte("corrupt")); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Event(ctx, 1, "", id); err == nil {
		t.Fatal("corrupt content accepted")
	}
}
