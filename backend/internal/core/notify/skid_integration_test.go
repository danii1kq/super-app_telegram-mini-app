package notify

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/apps/skid"
)

func TestSkidSubscriptionsDelivery(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	ctx := context.Background()
	service := skid.NewService(w.pool, w.delivery, "")
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := w.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE user_settings SET split_debt_notifications=false,split_debt_show_amounts=false WHERE user_id=1`)
	for _, id := range []int{2, 3} {
		exec(`INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name) SELECT convert_to(($1::bigint)::text,'UTF8'),telegram_id_sealed,key_id,'Other' FROM users WHERE id=1`, id)
		exec(`INSERT INTO user_settings(user_id,bot_notifications_opt_in) VALUES($1,$2)`, id, id == 2)
	}
	set := func(id int64, section string, on bool) {
		t.Helper()
		if err := service.SetSubscription(ctx, id, section, on); err != nil {
			t.Fatal(err)
		}
	}
	set(1, "sweets", true)
	set(2, "dairy", true)
	set(3, "sweets", true)
	offer := func(id, section string) map[string]any {
		return map[string]any{"id": id, "store": "small", "title": "Chocolate " + id, "section": section, "kind": "discount", "price": 49900, "endsAt": nil, "startsAt": nil}
	}
	offers := []map[string]any{offer("baseline", "sweets")}
	sync := func(stamp time.Time) {
		t.Helper()
		raw, err := json.Marshal(map[string]any{"version": 1, "city": "almaty", "stores": []map[string]any{{"id": "small", "status": "ok", "updatedAt": stamp}}, "offers": offers})
		if err != nil {
			t.Fatal(err)
		}
		if err = service.SyncCatalog(ctx, raw); err != nil {
			t.Fatal(err)
		}
	}
	count := func(state string) int {
		t.Helper()
		var n int
		if err := w.pool.QueryRow(ctx, `SELECT count(*) FROM notification_delivery WHERE kind='skid.digest' AND state=$1`, state).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	tick := func() {
		t.Helper()
		if err := w.tick(ctx); err != nil {
			t.Fatal(err)
		}
	}
	sync(time.Now())
	if count("pending") != 0 {
		t.Fatal("initial catalogue must be quiet")
	}
	expired := offer("expired", "sweets")
	expired["endsAt"] = time.Now().Add(-48 * time.Hour).UTC().Format("2006-01-02")
	oldObservation := offer("stale-observation", "sweets")
	oldObservation["verifiedAt"] = time.Now().Add(-72 * time.Hour)
	offers = append(offers, offer("new", "sweets"), offer("unrelated", "drinks"), expired, oldObservation)
	sync(time.Now())
	sync(time.Now())
	if count("pending") != 1 {
		t.Fatal("matching subscribers only, with no duplicate digest")
	}
	set(1, "sweets", true)
	if count("pending") != 1 {
		t.Fatal("idempotent subscribe cancelled a valid digest")
	}
	tick()
	if len(bot.messages) != 1 || !strings.Contains(bot.messages[0].Text, "Вкусняшки (1)") || strings.Contains(bot.messages[0].Text, "SruSplit") || !strings.HasSuffix(bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL, "start=skid_sweets") {
		t.Fatalf("wrong digest: %+v", bot.messages)
	}
	offers = append(offers, offer("stale", "sweets"))
	sync(time.Now().Add(-72 * time.Hour))
	if count("pending") != 0 {
		t.Fatal("stale source triggered a notification")
	}
	sync(time.Now())
	if count("pending") != 1 {
		t.Fatal("fresh new offer not queued")
	}
	claimed, err := w.claim(ctx)
	if err != nil || len(claimed) != 1 {
		t.Fatal(claimed, err)
	}
	set(1, "sweets", false)
	w.deliver(ctx, claimed[0])
	if len(bot.messages) != 1 || count("pending") != 0 {
		t.Fatal("unsubscribe must cancel claimed pending deliveries")
	}
	set(1, "sweets", true)
	offers = append(offers, offer("disabled", "sweets"))
	sync(time.Now())
	exec(`UPDATE user_settings SET bot_notifications_opt_in=false WHERE user_id=1`)
	tick()
	if len(bot.messages) != 1 {
		t.Fatal("general opt-out ignored")
	}
	exec(`UPDATE user_settings SET bot_notifications_opt_in=true WHERE user_id=1`)
	offers = append(offers, offer("late", "sweets"))
	sync(time.Now())
	w.now = func() time.Time { return time.Now().Add(25 * time.Hour) }
	tick()
	if len(bot.messages) != 1 || count("pending") != 0 {
		t.Fatal("expired queued digest delivered")
	}
	subs, err := service.Subscriptions(ctx, 1)
	if err != nil || !subs.BotOptIn || len(subs.Sections) != 1 || subs.Sections[0] != "sweets" {
		t.Fatal(subs, err)
	}
}
