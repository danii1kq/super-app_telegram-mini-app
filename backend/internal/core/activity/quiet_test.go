package activity

import (
	"testing"
	"time"
)

func TestQuietEndAcrossMidnightAndClockChange(t *testing.T) {
	var nightStart, nightEnd int16 = 22 * 60, 8 * 60
	for _, tt := range []struct{ now, end string }{
		{"2026-11-26T21:59:00+05:00", ""},
		{"2026-11-26T22:00:00+05:00", "2026-11-27T08:00:00+05:00"},
		{"2026-11-27T04:00:00+05:00", "2026-11-27T08:00:00+05:00"},
		{"2026-11-27T08:00:00+05:00", ""},
	} {
		now, _ := time.Parse(time.RFC3339, tt.now)
		got := QuietEnd(now, "Asia/Almaty", &nightStart, &nightEnd)
		if (tt.end == "" && !got.IsZero()) || (tt.end != "" && got.Format(time.RFC3339) != tt.end) {
			t.Errorf("%s: %s, want %q", tt.now, got, tt.end)
		}
	}
	now, _ := time.Parse(time.RFC3339, "2026-11-01T01:15:00-05:00")
	var beforeFold, afterFold int16 = 0, 90
	if got := QuietEnd(now, "America/New_York", &beforeFold, &afterFold); !got.IsZero() {
		t.Errorf("fall-back must not reopen an ended interval: %s", got)
	}
	if got := QuietEnd(now, "invalid", &nightStart, &nightEnd); !got.IsZero() {
		t.Errorf("invalid time zone created a quiet window: %s", got)
	}
}
