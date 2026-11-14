package day

import (
	"bytes"
	"context"
	"encoding/base64"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/secure"
)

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
