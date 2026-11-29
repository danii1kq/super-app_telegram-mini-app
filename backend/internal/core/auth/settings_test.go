package auth

import (
	"slices"
	"testing"
)

func TestKnownPinnedAppsPreservesOrder(t *testing.T) {
	got := KnownPinnedApps([]string{"split", "notes", "split", "art", "work", "doc", "game", "tinder", "pulse", "skid", "zen"})
	want := []string{"split", "art", "work", "doc", "game", "tinder", "pulse", "skid", "zen"}
	if !slices.Equal(got, want) {
		t.Fatalf("pinned = %v, want %v", got, want)
	}
	if KnownPinnedApps(nil) == nil {
		t.Fatal("default order must serialize as an empty array")
	}
}
