package notify

import (
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/user"
)

func TestQuietReplyDigestCoalescesAndRespectsLatestSettings(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	ctx := t.Context()
	for _, name := range []string{"000046_art", "000052_art_moderation_previews_rules", "000058_art_comment_moderation"} {
		raw, err := os.ReadFile("../../../../db/migrations/" + name + ".up.sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := w.pool.Exec(ctx, `INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name)
	 VALUES('other',''::bytea,'test','Other');
	 INSERT INTO social_posts(author_id,audience,body_public) VALUES(1,'public','A post');
	 INSERT INTO social_comments(post_id,author_id,body_public) VALUES(1,2,'First'),(1,2,'Second'),(1,2,'Third');
	 UPDATE user_settings SET activity_bot_notifications=true WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	minute := int16(now.Hour()*60 + now.Minute())
	start, end := (minute+1380)%1440, (minute+60)%1440
	zone := "UTC"
	patch := user.SettingsPatch{Timezone: &zone}
	if err := user.NewService(w.pool).UpdateSettings(ctx, 1, patch); err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx, `UPDATE user_settings SET activity_quiet_start=$1,activity_quiet_end=$2 WHERE user_id=1`, start, end); err != nil {
		t.Fatal(err)
	}
	record := func(target int64) error {
		return w.pool.InTx(ctx, func(tx pgx.Tx) error { return activity.Record(ctx, tx, w.delivery, 1, activity.FeedReply, target, 1) })
	}
	var group sync.WaitGroup
	errs := make(chan error, 2)
	for _, target := range []int64{1, 2} {
		group.Go(func() { errs <- record(target) })
	}
	group.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	var count int
	if err := w.pool.QueryRow(ctx, `SELECT count(*) FROM notification_delivery`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("queued %d deliveries for two replies: %v", count, err)
	}
	forceDue := func() {
		t.Helper()
		if _, err := w.pool.Exec(ctx, `UPDATE notification_delivery SET next_attempt_at=now() WHERE state='pending'`); err != nil {
			t.Fatal(err)
		}
	}
	forceDue()
	if err := w.tick(ctx); err != nil || len(bot.messages) != 0 {
		t.Fatalf("sent during quiet hours: %v", err)
	}
	w.now = func() time.Time { return now.Add(61 * time.Minute) }
	forceDue()
	other := *w
	ticks := make(chan error, 2)
	group.Go(func() { ticks <- w.tick(ctx) })
	group.Go(func() { ticks <- other.tick(ctx) })
	group.Wait()
	close(ticks)
	for err := range ticks {
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(bot.messages) != 1 || bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL != "https://t.me/srunal_test_bot?start=activity_replies" {
		t.Fatalf("expected one summary: %+v", bot.messages)
	}
	if err := record(3); err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx, `UPDATE user_activity SET read_at=now() WHERE target_id=3`); err != nil {
		t.Fatal(err)
	}
	forceDue()
	if err := w.tick(ctx); err != nil || len(bot.messages) != 1 {
		t.Fatalf("summary sent for read replies: %v", err)
	}
}
