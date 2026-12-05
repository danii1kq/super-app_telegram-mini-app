package notify

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/danii1kq/srunal/internal/apps/work"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

func TestWorkDeliveryAndChatReconnect(t *testing.T) {
	w, bot, enqueue := leaseFixture(t)
	ctx := context.Background()
	migration, err := os.ReadFile("../../../../db/migrations/000035_work.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx, string(migration)); err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx, `INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name)
	 VALUES ('author',''::bytea,'test','Author');
	 INSERT INTO work_tasks(author_id,title,category,body_sealed,key_id,state,assignee_id)
	 VALUES(2,'Private title','other',''::bytea,'test','assigned',1);
	 INSERT INTO work_events(task_id,actor_id,kind) VALUES(1,2,'assigned');
	 UPDATE user_settings SET split_debt_notifications=false WHERE user_id=1;`); err != nil {
		t.Fatal(err)
	}
	key := "work_assigned:1:1"
	sealed, err := w.delivery.SealString(`{"text":"old body"}`, work.NoticeAAD(1, key))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,dedupe_key)
	 VALUES(1,'work.assigned',$1,$2,$3)`, sealed.Ciphertext, sealed.KeyID, key); err != nil {
		t.Fatal(err)
	}
	bot.failure = &telegram.APIError{Description: "Forbidden: bot was blocked by the user"}
	if err := w.tick(ctx); err != nil || len(bot.messages) != 1 {
		t.Fatal(bot.messages, err)
	}
	message := bot.messages[0]
	if strings.Contains(message.Text, "Private") || strings.Contains(message.Text, "old body") || message.ReplyMarkup == nil ||
		!strings.HasSuffix(message.ReplyMarkup.InlineKeyboard[0][0].URL, "start=work_task_1") {
		t.Fatalf("unexpected work notification: %+v", message)
	}
	var available bool
	if err := w.pool.QueryRow(ctx, `SELECT bot_chat_available FROM user_settings WHERE user_id=1`).Scan(&available); err != nil || available {
		t.Fatalf("Telegram refused the private chat: %v %v", available, err)
	}
	if _, err := w.pool.Exec(ctx, `UPDATE user_settings SET split_debt_notifications=true WHERE user_id=1`); err != nil {
		t.Fatal(err)
	}
	bot.failure = nil
	enqueue("unreachable-chat")
	if err := w.tick(ctx); err != nil || len(bot.messages) != 1 {
		t.Fatal(bot.messages, err)
	}
}
