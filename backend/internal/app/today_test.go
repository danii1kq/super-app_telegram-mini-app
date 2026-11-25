package app

import (
	"testing"
	"time"
)

func TestTodayBoundsUsesCalendarDays(t *testing.T) {
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	start, end := todayBounds(time.Date(2026, 3, 8, 23, 40, 0, 0, loc))
	if start.Format(time.RFC3339) != "2026-03-08T00:00:00-05:00" || end.Format(time.RFC3339) != "2026-03-09T00:00:00-04:00" {
		t.Fatalf("unexpected DST bounds: %s to %s", start, end)
	}
}
