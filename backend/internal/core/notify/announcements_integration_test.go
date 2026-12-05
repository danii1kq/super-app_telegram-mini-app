package notify

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/announcements"
	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/moderation"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

func TestAnnouncementRoleReplayAndUnsubscribe(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	ctx := context.Background()
	index, err := secure.NewLookupIndex(base64.StdEncoding.EncodeToString([]byte(strings.Repeat("a", 32))))
	if err != nil {
		t.Fatal(err)
	}
	session := auth.NewService(w.pool, index, w.delivery, time.Hour, w.identity)
	admin, adminToken, err := session.Login(ctx, auth.InitData{TelegramID: 11})
	if err != nil {
		t.Fatal(err)
	}
	reader, readerToken, err := session.Login(ctx, auth.InitData{TelegramID: 12})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.pool.Exec(ctx, `UPDATE users SET role='admin' WHERE id=$1`, admin.ID); err != nil {
		t.Fatal(err)
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := w.pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE user_settings SET news_subscribed_at=now()-interval '1 minute',bot_notifications_opt_in=true
	 WHERE user_id IN (1,$1)`, reader.ID)
	mux := http.NewServeMux()
	announcements.Register(mux, w.pool, session, moderation.NewService(w.pool.Pool, w.delivery))
	call := func(method, url, token, input string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, url, strings.NewReader(input))
		r.Header.Set("Authorization", "Bearer "+token)
		r.Header.Set("Content-Type", "application/json")
		result := httptest.NewRecorder()
		mux.ServeHTTP(result, r)
		return result
	}
	draft := `{"request_id":"caaa522c-2d76-45ff-b032-1edc329b9f34","title":"Planned maintenance","body":"The app will return shortly."}`
	if response := call(http.MethodPost, "/api/v1/admin/announcements", readerToken, draft); response.Code != http.StatusForbidden {
		t.Fatal(response.Code, response.Body.String())
	}
	for range 2 {
		if response := call(http.MethodPost, "/api/v1/admin/announcements", adminToken, draft); response.Code != http.StatusCreated {
			t.Fatal(response.Code, response.Body.String())
		}
	}
	if response := call(http.MethodPost, "/api/v1/admin/announcements", adminToken, strings.Replace(draft, "maintenance", "update", 1)); response.Code != http.StatusConflict {
		t.Fatal(response.Code, response.Body.String())
	}
	exec(`UPDATE user_settings SET news_subscribed_at=now(),bot_notifications_opt_in=true WHERE user_id=$1`, admin.ID)
	for range 2 {
		if err := w.queueAnnouncements(ctx); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE user_settings SET news_subscribed_at=NULL WHERE user_id=$1`, reader.ID)
	for range 3 {
		if err := w.tick(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if len(bot.messages) != 1 || bot.messages[0].ChatID != 12345 ||
		!strings.Contains(bot.messages[0].Text, "Planned maintenance") ||
		!strings.HasSuffix(bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL, "start=announcement_1") {
		t.Fatalf("expected only the subscribed chat: %+v", bot.messages)
	}
	if response := call(http.MethodGet, "/api/v1/announcements/1", readerToken, ""); response.Code != http.StatusOK ||
		!strings.Contains(response.Body.String(), "The app will return shortly.") {
		t.Fatal(response.Code, response.Body.String())
	}
}
