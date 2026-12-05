package notify

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/apps/day"
	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/telegram"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type leasedBot struct {
	mu       sync.Mutex
	messages []telegram.SendMessageRequest
	failure  error
}

func (b *leasedBot) SendMessage(_ context.Context, r telegram.SendMessageRequest) (int64, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.messages = append(b.messages, r)
	return 1, b.failure
}

func leaseFixture(t *testing.T) (*Worker, *leasedBot, func(string) int64) {
	t.Helper()
	dsn := os.Getenv("SRUNAL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SRUNAL_TEST_DATABASE_URL")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("notify_lease_%d", time.Now().UnixNano())
	if _, err = admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE"); admin.Close() })
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	for _, name := range []string{"000001_core_identity.up.sql", "000002_social_chat.up.sql", "000004_session_initdata.up.sql", "000006_split.up.sql", "000009_split_receipts_debts.up.sql", "000010_split_report_media_notify.up.sql", "000018_split_payment_confirmation.up.sql", "000020_split_reminders.up.sql", "000030_tinder_notifications.up.sql", "000042_roles_and_moderation.up.sql", "000044_skid_subscriptions.up.sql", "000034_friends.up.sql", "000041_friends_visible.up.sql", "000060_user_activity.up.sql", "000069_activity_quiet_hours.up.sql", "000033_day_builtin.up.sql"} {
		raw, err := os.ReadFile("../../../../db/migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	for _, file := range []string{"000045_skid_price_tools.up.sql", "000089_bot_chat_availability.up.sql", "000090_announcements.up.sql"} {
		raw, err := os.ReadFile("../../../../db/migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, `ALTER TABLE users ADD COLUMN sruzen_access boolean NOT NULL DEFAULT false`); err != nil {
		t.Fatal(err)
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	identity, err := cipher.SealString("12345", "user:telegram_id")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name)VALUES('test',$1,$2,'Tester')`, identity.Ciphertext, identity.KeyID); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO user_settings(user_id,bot_notifications_opt_in)VALUES(1,true)`); err != nil {
		t.Fatal(err)
	}
	bot := &leasedBot{}
	w := NewWorker(&postgres.Pool{Pool: pool}, bot, cipher, cipher, telegram.MiniAppURL("srunal_test_bot", ""))
	w.batch = 1
	enqueue := func(key string) int64 {
		raw, err := json.Marshal(payload{Text: "SruSplit: 2 500,00 ₸", ButtonURL: "/apps/split/1/debts", ButtonText: "Open"})
		if err != nil {
			t.Fatal(err)
		}
		sealed, err := cipher.Seal(raw, noticeAAD(1, key))
		if err != nil {
			t.Fatal(err)
		}
		var id int64
		if err = pool.QueryRow(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,dedupe_key)VALUES(1,'split.test',$1,$2,$3)RETURNING id`, sealed.Ciphertext, sealed.KeyID, key).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	return w, bot, enqueue
}

func TestWorkersLeaseAndFenceExpiredClaims(t *testing.T) {
	w, bot, enqueue := leaseFixture(t)
	ctx := context.Background()
	id := enqueue("one")
	other := NewWorker(w.pool, bot, w.delivery, w.identity, w.miniAppURL)
	other.batch = 1
	var wg sync.WaitGroup
	var a, b []job
	var errA, errB error
	wg.Add(2)
	go func() { defer wg.Done(); a, errA = w.claim(ctx) }()
	go func() { defer wg.Done(); b, errB = other.claim(ctx) }()
	wg.Wait()
	if errA != nil || errB != nil || len(a)+len(b) != 1 {
		t.Fatal(a, b, errA, errB)
	}
	old := append(a, b...)[0]
	if _, err := w.pool.Exec(ctx, `UPDATE notification_delivery SET lease_until=now()-interval '1 second' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	current, err := other.claim(ctx)
	if err != nil || len(current) != 1 {
		t.Fatal(current, err)
	}
	w.deliver(ctx, old)
	if len(bot.messages) != 0 {
		t.Fatal("expired owner sent a message")
	}
	if _, err = w.pool.Exec(ctx, `UPDATE user_settings SET split_debt_show_amounts=false WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	other.deliver(ctx, current[0])
	if len(bot.messages) != 1 || strings.Contains(bot.messages[0].Text, "500") || bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL != "https://t.me/srunal_test_bot?start=split_debts_1" {
		t.Fatal(bot.messages)
	}
	var state string
	if err = w.pool.QueryRow(ctx, `SELECT state FROM notification_delivery WHERE id=$1`, id).Scan(&state); err != nil || state != "sent" {
		t.Fatal(state, err)
	}
}

func TestActivityDeliveryUsesOwnSwitchAndRechecksTarget(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	ctx := t.Context()
	if _, err := w.pool.Exec(ctx, `INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name)
	 VALUES('other',''::bytea,'test','Other');
	 INSERT INTO social_posts(author_id,audience,body_public) VALUES(1,'public','A post');
	 INSERT INTO social_comments(post_id,author_id,body_public) VALUES(1,2,'First'),(1,2,'Private excerpt'),(1,2,'Third');
	 UPDATE user_settings SET split_debt_notifications=false, split_debt_show_amounts=false WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	record := func(target int64) {
		t.Helper()
		for range 2 {
			if err := w.pool.InTx(ctx, func(tx pgx.Tx) error {
				return activity.Record(ctx, tx, w.delivery, 1, activity.FeedReply, target, 1)
			}); err != nil {
				t.Fatal(err)
			}
		}
	}
	record(1)
	if err := w.tick(ctx); err != nil || len(bot.messages) != 0 {
		t.Fatal(bot.messages, err)
	}
	if _, err := w.pool.Exec(ctx, `UPDATE user_settings SET activity_bot_notifications=true WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	record(2)
	if err := w.tick(ctx); err != nil || len(bot.messages) != 1 {
		t.Fatal(bot.messages, err)
	}
	sent := bot.messages[0]
	if strings.Contains(sent.Text, "Private excerpt") || sent.ReplyMarkup == nil ||
		sent.ReplyMarkup.InlineKeyboard[0][0].URL != "https://t.me/srunal_test_bot?start=feed_comment_1_2" {
		t.Fatal(sent)
	}
	record(3)
	if _, err := w.pool.Exec(ctx, `UPDATE social_comments SET hidden_at=now() WHERE id=3`); err != nil {
		t.Fatal(err)
	}
	if err := w.tick(ctx); err != nil || len(bot.messages) != 1 {
		t.Fatal(bot.messages, err)
	}
	var count int
	if err := w.pool.QueryRow(ctx, `SELECT count(*) FROM user_activity WHERE user_id=1`).Scan(&count); err != nil || count != 3 {
		t.Fatal(count, err)
	}
}

func TestWorkerRetriesAndChecksLatestPreference(t *testing.T) {
	w, bot, enqueue := leaseFixture(t)
	ctx := context.Background()
	id := enqueue("retry")
	jobs, err := w.claim(ctx)
	if err != nil || len(jobs) != 1 {
		t.Fatal(jobs, err)
	}
	bot.failure = &telegram.APIError{Description: "Too Many Requests", RetryAfter: 30}
	w.deliver(ctx, jobs[0])
	var attempts int
	var lease *time.Time
	if err = w.pool.QueryRow(ctx, `SELECT attempts,lease_until FROM notification_delivery WHERE id=$1`, id).Scan(&attempts, &lease); err != nil || attempts != 1 || lease != nil {
		t.Fatal(attempts, lease, err)
	}
	if _, err = w.pool.Exec(ctx, `UPDATE notification_delivery SET next_attempt_at=now() WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	jobs, err = w.claim(ctx)
	if err != nil || len(jobs) != 1 {
		t.Fatal(jobs, err)
	}
	if _, err = w.pool.Exec(ctx, `UPDATE user_settings SET bot_notifications_opt_in=false WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	w.deliver(ctx, jobs[0])
	if len(bot.messages) != 1 {
		t.Fatal("ignored latest notification preference")
	}
	var state string
	if err = w.pool.QueryRow(ctx, `SELECT state FROM notification_delivery WHERE id=$1`, id).Scan(&state); err != nil || state != "skipped" {
		t.Fatal(state, err)
	}
}

func TestIdentityMigrationAndLoginKeepContentKeyAwayFromWorker(t *testing.T) {
	w, bot, enqueue := leaseFixture(t)
	ctx := context.Background()
	rawKey := make([]byte, 32)
	rawKey[0] = 19
	identity, err := secure.NewCipher(base64.StdEncoding.EncodeToString(rawKey))
	if err != nil {
		t.Fatal(err)
	}
	index, err := secure.NewLookupIndex(base64.StdEncoding.EncodeToString(rawKey))
	if err != nil {
		t.Fatal(err)
	}
	service := auth.NewService(w.pool, index, w.delivery, time.Hour, identity)
	if err = service.MigrateIdentityKeys(ctx); err != nil {
		t.Fatal(err)
	}
	if err = service.MigrateIdentityKeys(ctx); err != nil {
		t.Fatal("migration replay", err)
	}
	var raw []byte
	var key string
	if err = w.pool.QueryRow(ctx, `SELECT telegram_id_sealed,key_id FROM users WHERE id=1`).Scan(&raw, &key); err != nil {
		t.Fatal(err)
	}
	plain, err := identity.OpenString(secure.Sealed{Ciphertext: raw, KeyID: key}, "user:telegram_id")
	if err != nil || plain != "12345" {
		t.Fatal("existing identity not migrated", err)
	}
	if _, err = w.delivery.OpenString(secure.Sealed{Ciphertext: raw, KeyID: key}, "user:telegram_id"); err == nil {
		t.Fatal("content key can still read migrated identity")
	}
	user, token, err := service.Login(ctx, auth.InitData{TelegramID: 6789, FirstName: "Identity test", Raw: "signed-test-data"})
	if err != nil {
		t.Fatal(err)
	}
	if err = w.pool.QueryRow(ctx, `SELECT telegram_id_sealed,key_id FROM users WHERE id=$1`, user.ID).Scan(&raw, &key); err != nil {
		t.Fatal(err)
	}
	plain, err = identity.OpenString(secure.Sealed{Ciphertext: raw, KeyID: key}, "user:telegram_id")
	if err != nil || plain != "6789" {
		t.Fatal("new identity not isolated", err)
	}
	if value, err := service.InitDataFor(ctx, user.ID, token); err != nil || value != "signed-test-data" {
		t.Fatal("content session broke", err)
	}
	w.identity = identity
	enqueue("after-migration")
	jobs, err := w.claim(ctx)
	if err != nil || len(jobs) != 1 {
		t.Fatal(jobs, err)
	}
	w.deliver(ctx, jobs[0])
	if len(bot.messages) != 1 || bot.messages[0].ChatID != 12345 {
		t.Fatal("worker could not deliver migrated identity", bot.messages)
	}
}

func TestTinderDeliveryUsesItsOwnCipherContextAndPreferences(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	ctx := context.Background()
	if _, err := w.pool.Exec(ctx, `UPDATE user_settings SET split_debt_notifications=false,split_debt_show_amounts=false WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	enqueue := func(key string) {
		plain, err := json.Marshal(payload{Text: "SruTinder: match with Tester", ButtonURL: "/apps/tinder", ButtonText: "Open Tinder"})
		if err != nil {
			t.Fatal(err)
		}
		sealed, err := w.delivery.Seal(plain, "tinder_notice:1:"+key)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.pool.Exec(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,dedupe_key)VALUES(1,'tinder.matched',$1,$2,$3)`, sealed.Ciphertext, sealed.KeyID, key); err != nil {
			t.Fatal(err)
		}
	}
	enqueue("match:first")
	if err := w.tick(ctx); err != nil {
		t.Fatal(err)
	}
	if len(bot.messages) != 1 || bot.messages[0].Text != "SruTinder: match with Tester" || bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL != "https://t.me/srunal_test_bot?start=tinder" {
		t.Fatal(bot.messages)
	}
	enqueue("match:second")
	if _, err := w.pool.Exec(ctx, `UPDATE user_settings SET tinder_match_notifications=false WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	if err := w.tick(ctx); err != nil {
		t.Fatal(err)
	}
	if len(bot.messages) != 1 {
		t.Fatal("ignored Tinder notification preference")
	}
}

func TestActivityReadAllAffectsOnlyTheCurrentAccount(t *testing.T) {
	w, _, _ := leaseFixture(t)
	ctx := t.Context()
	if _, err := w.pool.Exec(ctx, `INSERT INTO users (telegram_id_lookup,telegram_id_sealed,key_id,public_name)
	 VALUES('other',''::bytea,'test','Other');
	 INSERT INTO user_activity(user_id,kind,target_id,related_id)
	 SELECT 1,'feed_reply',n,1 FROM generate_series(1,25) n;
	 INSERT INTO user_activity(user_id,kind,target_id,related_id) VALUES(2,'feed_reply',1,1)`); err != nil {
		t.Fatal(err)
	}
	const token = "test-activity-user"
	if _, err := w.pool.Exec(ctx, `INSERT INTO sessions(user_id,token_hash,expires_at) VALUES(1,$1,now()+interval '1 hour')`, secure.TokenHash(token)); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	activity.Register(mux, auth.NewService(w.pool, nil, w.delivery, time.Hour), w.pool)
	request := func(method, path string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, nil)
		r.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		mux.ServeHTTP(out, r)
		return out
	}
	if res := request("GET", "/api/v1/me/activity?unread=1"); res.Code != 200 || !strings.Contains(res.Body.String(), `"next":"6"`) {
		t.Fatal(res.Code, res.Body.String())
	}
	for range 2 {
		if res := request("POST", "/api/v1/me/activity/read-all"); res.Code != 204 {
			t.Fatal(res.Code, res.Body.String())
		}
	}
	if res := request("GET", "/api/v1/me/activity?unread=1"); res.Code != 200 || !strings.Contains(res.Body.String(), `"items":[]`) {
		t.Fatal(res.Code, res.Body.String())
	}
	var otherUnread int
	if err := w.pool.QueryRow(ctx, `SELECT count(*) FROM user_activity WHERE user_id=2 AND read_at IS NULL`).Scan(&otherUnread); err != nil || otherUnread != 1 {
		t.Fatal(otherUnread, err)
	}
}

func TestDayReminderUsesGeneralBotSettingAndKeepsEventPrivate(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	ctx := t.Context()
	if _, err := w.pool.Exec(ctx, `UPDATE user_settings SET split_debt_notifications=false WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	s := day.NewService(w.pool, nil, w.delivery)
	s.SetDelivery(w.delivery)
	minutes, off := 15, 0
	start := time.Now().Add(5 * time.Minute)
	input := day.CreateEventInput{Title: "Private title", SourceRef: "work_task:25", StartsAt: start.Format(time.RFC3339),
		EndsAt: start.Add(30 * time.Minute).Format(time.RFC3339), ReminderMinutes: &minutes}
	first, err := s.Create(ctx, 1, "", input)
	if err != nil || first.ReminderMinutes != 15 || first.SourceRef != "work_task:25" {
		t.Fatal(first, err)
	}
	if err = w.tick(ctx); err != nil || len(bot.messages) != 1 {
		t.Fatal(bot.messages, err)
	}
	sent := bot.messages[0]
	if strings.Contains(sent.Text, input.Title) || sent.ReplyMarkup == nil ||
		sent.ReplyMarkup.InlineKeyboard[0][0].URL != "https://t.me/srunal_test_bot?start=day_event_"+first.ID {
		t.Fatal(sent)
	}
	input.Title = "Edited title"
	firstID, _ := strconv.ParseInt(first.ID, 10, 64)
	if _, err = s.Update(ctx, 1, "", firstID, first.Version, input); err != nil {
		t.Fatal(err)
	}
	second, err := s.Create(ctx, 1, "", input)
	if err != nil {
		t.Fatal(err)
	}
	secondID, _ := strconv.ParseInt(second.ID, 10, 64)
	input.ReminderMinutes = &off
	input.SourceRef = ""
	changed, err := s.Update(ctx, 1, "", secondID, second.Version, input)
	if err != nil || changed.ReminderMinutes != 0 || changed.SourceRef != "work_task:25" {
		t.Fatal(changed, err)
	}
	if err = w.tick(ctx); err != nil || len(bot.messages) != 1 {
		t.Fatal(bot.messages, err)
	}
}
