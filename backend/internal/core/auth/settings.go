package auth

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"
)

// Settings is the per-user shell configuration.
type Settings struct {
	Lang           string
	Theme          string
	Timezone       string
	Pinned         []string
	FriendsVisible bool
	PlukSeen       bool
}

// KnownPinnedApps keeps supported catalogue IDs in their requested order.
func KnownPinnedApps(input []string) []string {
	out := make([]string, 0, min(len(input), 8))
	for _, id := range input {
		switch id {
		case "game", "tinder", "skid", "art", "doc", "work", "split", "pulse":
			if !slices.Contains(out, id) {
				out = append(out, id)
			}
		}
	}
	return out
}

// Settings reads the user's shell settings, falling back to defaults when the
// row is missing.
func (s *Service) Settings(ctx context.Context, userID int64) (Settings, error) {
	var out Settings
	err := s.pool.QueryRow(ctx,
		`SELECT lang, theme, timezone, pinned_apps, friends_visible, pluk_announcement_seen FROM user_settings WHERE user_id = $1`, userID,
	).Scan(&out.Lang, &out.Theme, &out.Timezone, &out.Pinned, &out.FriendsVisible, &out.PlukSeen)
	if errors.Is(err, pgx.ErrNoRows) {
		return Settings{Lang: "ru", Theme: "auto", Timezone: "Asia/Almaty", Pinned: []string{}, FriendsVisible: true}, nil
	}
	if err != nil {
		return Settings{}, err
	}
	out.Pinned = KnownPinnedApps(out.Pinned)
	return out, nil
}
