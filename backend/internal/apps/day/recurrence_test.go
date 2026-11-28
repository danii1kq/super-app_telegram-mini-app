package day

import (
	"context"
	"encoding/base64"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/secure"
)

func recurrenceService(t *testing.T) *Service {
	t.Helper()
	base := importTestService(t)
	for _, name := range []string{"000033_day_builtin.up.sql", "000075_day_timetable_series.up.sql"} {
		raw, err := os.ReadFile("../../../../db/migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := base.pool.Exec(context.Background(), string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	return NewService(base.pool, NewClient("", ""), cipher)
}

func TestTimetableIncludesLastDayAndEditsOnlyOneOccurrence(t *testing.T) {
	s := recurrenceService(t)
	ctx := context.Background()
	input := timetableConfirmInput{ClientID: "import-one", Timezone: "Asia/Almaty", Repeat: true, LastDate: "2026-11-23", Items: []timetableSeriesInput{{
		Title: "Algebra", StartsAt: "2026-11-16T04:00:00Z", EndsAt: "2026-11-16T05:30:00Z", Location: "A1",
	}}}
	result, err := s.ConfirmTimetable(ctx, 1, input)
	if err != nil || len(result) != 1 || result[0].Occurrences != 2 || result[0].LastDate != "2026-11-23" {
		t.Fatalf("confirmation: %#v %v", result, err)
	}
	again, err := s.ConfirmTimetable(ctx, 1, input)
	if err != nil || len(again) != 1 || again[0].ID != result[0].ID {
		t.Fatalf("idempotent confirmation: %#v %v", again, err)
	}
	from := time.Date(2026, 11, 15, 0, 0, 0, 0, time.UTC)
	to := time.Date(2026, 11, 25, 0, 0, 0, 0, time.UTC)
	events, err := s.nativeWindow(ctx, 1, from, to, 0)
	if err != nil || len(events) != 2 || events[1].StartsAt.In(time.FixedZone("Almaty", 5*3600)).Hour() != 9 {
		t.Fatalf("series window: %#v %v", events, err)
	}
	originalID := events[0].ID
	seriesID, date, err := parseSeriesEventID(originalID)
	if err != nil {
		t.Fatal(err)
	}
	updated, err := s.nativeUpdateSeriesOccurrence(ctx, 1, seriesID, date, events[0].Version, CreateEventInput{
		Title: "Algebra moved", StartsAt: "2026-11-17T06:00:00Z", EndsAt: "2026-11-17T07:30:00Z", Location: "B2",
	})
	if err != nil || updated.ID != originalID {
		t.Fatalf("move: %#v %v", updated, err)
	}
	events, err = s.nativeWindow(ctx, 1, from, to, 0)
	if err != nil || len(events) != 2 {
		t.Fatalf("moved window: %#v %v", events, err)
	}
	moved, untouched := 0, 0
	for _, event := range events {
		if event.Title == "Algebra moved" && event.ID == originalID {
			moved++
		}
		if event.Title == "Algebra" && event.StartsAt.Day() == 23 {
			untouched++
		}
	}
	if moved != 1 || untouched != 1 {
		t.Fatalf("move changed siblings: %#v", events)
	}
	loaded, err := s.nativeSeriesEvent(ctx, 1, seriesID, date)
	if err != nil || loaded.ID != originalID || loaded.Title != "Algebra moved" {
		t.Fatalf("stable event ID: %#v %v", loaded, err)
	}
	if err := s.nativeCancelSeriesOccurrence(ctx, 1, seriesID, date, loaded.Version); err != nil {
		t.Fatal(err)
	}
	events, err = s.nativeWindow(ctx, 1, from, to, 0)
	if err != nil || len(events) != 1 || events[0].StartsAt.Day() != 23 {
		t.Fatalf("cancel left wrong events: %#v %v", events, err)
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM day_event_series`).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
	id, _ := strconv.ParseInt(result[0].ID, 10, 64)
	if _, err := s.nativeSeriesEvent(ctx, 2, id, "2026-11-16"); err == nil {
		t.Fatal("another account read the timetable")
	}
}

func TestTimetableConcurrentRetryCreatesOneSeries(t *testing.T) {
	s := recurrenceService(t)
	ctx := context.Background()
	input := timetableConfirmInput{ClientID: "concurrent", Timezone: "UTC", Repeat: false, LastDate: "2026-11-16", Items: []timetableSeriesInput{{
		Title: "Seminar", StartsAt: "2026-11-16T09:00:00Z", EndsAt: "2026-11-16T10:00:00Z",
	}}}
	var group sync.WaitGroup
	results := make(chan error, 2)
	for range 2 {
		group.Add(1)
		go func() {
			defer group.Done()
			_, err := s.ConfirmTimetable(ctx, 1, input)
			results <- err
		}()
	}
	group.Wait()
	close(results)
	for err := range results {
		if err != nil {
			t.Fatal(err)
		}
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM day_event_series`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("series count %d, %v", count, err)
	}
	changed := input
	changed.Items[0].Title = "Changed"
	if _, err := s.ConfirmTimetable(ctx, 1, changed); err == nil {
		t.Fatal("same client ID accepted a different timetable")
	}
}
