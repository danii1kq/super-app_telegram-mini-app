package notify

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/apps/skid"
)

func TestPriceWatchesHistoryAndDelivery(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	w.batch = 20
	ctx := context.Background()
	s := skid.NewService(w.pool, w.delivery, "")
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := w.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE user_settings SET split_debt_notifications=false,split_debt_show_amounts=false WHERE user_id=1`)
	exec(`INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name) SELECT 'other',telegram_id_sealed,key_id,'Other' FROM users WHERE id=1`)
	exec(`INSERT INTO user_settings(user_id,bot_notifications_opt_in) VALUES(2,true)`)
	stamp := time.Now().UTC()
	sync := func(price int64) {
		t.Helper()
		stamp = stamp.Add(time.Second)
		raw, err := json.Marshal(map[string]any{"version": 1, "city": "almaty", "stores": []map[string]any{{"id": "small", "status": "ok", "updatedAt": stamp}}, "offers": []map[string]any{{"id": "price-product", "store": "small", "title": "Кофе", "section": "drinks", "kind": "discount", "price": price, "verifiedAt": stamp}}})
		if err != nil {
			t.Fatal(err)
		}
		if err = s.SyncCatalog(ctx, raw); err != nil {
			t.Fatal(err)
		}
	}
	set := func(user int64, target *int64) {
		t.Helper()
		if err := s.SetWatch(ctx, user, "price-product", target); err != nil {
			t.Fatal(err)
		}
	}
	pending := func(user int64) int {
		t.Helper()
		var n int
		if err := w.pool.QueryRow(ctx, `SELECT count(*) FROM notification_delivery WHERE kind='skid.price' AND user_id=$1 AND state='pending'`, user).Scan(&n); err != nil {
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
	sync(60000)
	target, other := int64(50000), int64(20000)
	set(1, &target)
	set(2, &other)
	if pending(1) != 0 || pending(2) != 0 {
		t.Fatal("alert before target reached")
	}
	sync(40000)
	sync(40000)
	if pending(1) != 1 || pending(2) != 0 {
		t.Fatal("duplicate alerts or another user's target ignored")
	}
	tick()
	if len(bot.messages) != 1 || !strings.Contains(bot.messages[0].Text, "500.00") || strings.Contains(bot.messages[0].Text, "SruSplit") || !strings.HasSuffix(bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL, "start=skid_offer_price-product") {
		t.Fatalf("wrong price alert: %+v", bot.messages)
	}
	sync(30000)
	if pending(1) != 0 {
		t.Fatal("same below-target period must stay quiet")
	}
	sync(65000)
	sync(45000)
	set(1, &target)
	if pending(1) != 1 {
		t.Fatal("new crossing did not re-arm, or idempotent save cancelled it")
	}
	jobs, err := w.claim(ctx)
	if err != nil || len(jobs) != 1 {
		t.Fatal(jobs, err)
	}
	set(1, nil)
	w.deliver(ctx, jobs[0])
	if len(bot.messages) != 1 {
		t.Fatal("cancelled price watch delivered")
	}
	sync(15000)
	if pending(2) != 1 {
		t.Fatal("second user's own threshold not reached")
	}
	exec(`UPDATE user_settings SET bot_notifications_opt_in=false WHERE user_id=2`)
	tick()
	if len(bot.messages) != 1 {
		t.Fatal("general opt-out ignored")
	}
	one, err := s.Watches(ctx, 1)
	if err != nil || len(one.Watches) != 0 {
		t.Fatal(one, err)
	}
	two, err := s.Watches(ctx, 2)
	if err != nil || len(two.Watches) != 1 || two.Watches[0].TargetPrice != other {
		t.Fatal(two, err)
	}
	history, err := s.History(ctx, "price-product")
	if err != nil || len(history.Points) < 5 || history.Minimum == nil || *history.Minimum != 15000 {
		t.Fatal(history, err)
	}
	bad := int64(0)
	if s.SetWatch(ctx, 1, "price-product", &bad) == nil || s.SetWatch(ctx, 1, "missing", &target) == nil {
		t.Fatal("invalid target or missing product accepted")
	}
}
