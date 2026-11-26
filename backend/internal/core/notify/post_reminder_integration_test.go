package notify

import (
	"context"
	"errors"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func TestPostReminderVisibilityAndReplacement(t *testing.T) {
	worker, bot, _ := leaseFixture(t)
	ctx := context.Background()
	for _, name := range []string{"000046_art", "000052_art_moderation_previews_rules", "000067_post_reminders"} {
		raw, err := os.ReadFile("../../../../db/migrations/" + name + ".up.sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = worker.pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := worker.pool.Exec(ctx, `INSERT INTO social_posts(author_id,audience,body_public) VALUES(1,'public','A post')`); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	set := func(due time.Time) error {
		return changePostReminder(ctx, worker.pool, worker.delivery, 1, "feed", 1, due, true)
	}
	for _, due := range []time.Time{now.Add(-time.Minute), now.Add(-time.Second), now.Add(-time.Second)} {
		if err := set(due); err != nil {
			t.Fatal(err)
		}
	}
	_, items, err := TodayNotifications(ctx, worker.pool, 1, now.Add(-time.Hour), now.Add(time.Hour))
	if err != nil || len(items) != 1 || items[0].PostID != "1" || !items[0].DueAt.Equal(now.Add(-time.Second)) {
		t.Fatalf("reminders = %+v, err = %v", items, err)
	}
	if err := worker.tick(ctx); err != nil {
		t.Fatal(err)
	}
	if err := worker.tick(ctx); err != nil {
		t.Fatal(err)
	}
	if len(bot.messages) != 1 || bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL != "https://t.me/srunal_test_bot?start=feed_post_1" {
		t.Fatalf("unexpected deliveries: %+v", bot.messages)
	}
	if err := set(now); err != nil {
		t.Fatal(err)
	}
	if _, err := worker.pool.Exec(ctx, `UPDATE social_posts SET hidden_at=now() WHERE id=1`); err != nil {
		t.Fatal(err)
	}
	_, items, err = TodayNotifications(ctx, worker.pool, 1, now.Add(-time.Hour), now.Add(time.Hour))
	if err != nil || len(items) != 0 {
		t.Fatalf("hidden post visible: %+v, err = %v", items, err)
	}
	var response *httpapi.Error
	if err := set(now.Add(time.Hour)); !errors.As(err, &response) || response.Status != http.StatusNotFound {
		t.Fatalf("setting a hidden target: %v", err)
	}
	if err := worker.tick(ctx); err != nil {
		t.Fatal(err)
	}
	if len(bot.messages) != 1 {
		t.Fatal("delivered a hidden post")
	}
}
