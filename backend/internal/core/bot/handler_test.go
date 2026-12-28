package bot

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/telegram"
)

// recorder captures what the bot tried to send.
type recorder struct {
	sent []telegram.SendMessageRequest
	err  error
}

func (r *recorder) SendMessage(_ context.Context, req telegram.SendMessageRequest) (int64, error) {
	if r.err != nil {
		return 0, r.err
	}
	r.sent = append(r.sent, req)
	return 1, nil
}

func newHandler(sender *recorder) *Handler {
	return NewHandler(sender, "test-secret", "https://t.me/srunal_bot/srunal", "srunal_bot")
}

// post sends one update through the handler.
func post(t *testing.T, h *Handler, secret, body string) *httptest.ResponseRecorder {
	t.Helper()
	mux := http.NewServeMux()
	h.Register(mux)

	request := httptest.NewRequest(http.MethodPost, "/bot/webhook", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	if secret != "" {
		request.Header.Set("X-Telegram-Bot-Api-Secret-Token", secret)
	}
	response := httptest.NewRecorder()
	mux.ServeHTTP(response, request)
	return response
}

// startUpdate is a /start message from a private chat.
const startUpdate = `{"update_id":1,"message":{"message_id":1,"date":1700000000,
"chat":{"id":42,"type":"private"},"from":{"id":42,"is_bot":false,"first_name":"Дима"},
"text":"/start"}}`

// TestStartSendsGreetingWithButton: the bot answers /start and the button opens
// the Mini App.
func TestStartSendsGreetingWithButton(t *testing.T) {
	sender := &recorder{}
	response := post(t, newHandler(sender), "test-secret", startUpdate)

	if response.Code != http.StatusOK {
		t.Fatalf("status: got %d, want 200", response.Code)
	}
	if len(sender.sent) != 1 {
		t.Fatalf("expected one message, got %d", len(sender.sent))
	}

	message := sender.sent[0]
	if message.ChatID != 42 {
		t.Fatalf("chat id: got %d, want 42", message.ChatID)
	}
	if !strings.Contains(message.Text, "Дима") {
		t.Fatalf("greeting must use the first name, got %q", message.Text)
	}
	if message.ReplyMarkup == nil || len(message.ReplyMarkup.InlineKeyboard) == 0 {
		t.Fatal("the greeting must carry the open-app button")
	}
	button := message.ReplyMarkup.InlineKeyboard[0][0]
	if button.URL != "https://t.me/srunal_bot/srunal" {
		t.Fatalf("button url: got %q", button.URL)
	}
	if button.Text == "" {
		t.Fatal("the button needs a label")
	}
}

func TestStartUsesWebAppButtonForPublicURL(t *testing.T) {
	sender := &recorder{}
	h := NewHandler(sender, "test-secret", "https://srunal.example/", "srunal_bot")
	if code := post(t, h, "test-secret", startUpdate).Code; code != http.StatusOK {
		t.Fatal(code)
	}
	button := sender.sent[0].ReplyMarkup.InlineKeyboard[0][0]
	if button.URL != "" || button.WebApp == nil || button.WebApp.URL != "https://srunal.example/" {
		t.Fatalf("must open a real Mini App without requiring a BotFather short name: %+v", button)
	}
}

func TestNewYearGreetingUsesAlmatyTimeAndExpires(t *testing.T) {
	for _, tc := range []struct{ at, lang, want string }{
		{"2026-12-27T18:59:59Z", "ru", ""},
		{"2026-12-31T18:59:59Z", "ru", "С наступающим, Дима!"},
		{"2026-12-31T19:00:00Z", "ru", "С Новым годом, Дима!"},
		{"2026-12-31T19:00:00Z", "kk-KZ", "Жаңа жылыңызбен, Дима!"},
		{"2027-01-10T18:59:59Z", "en", "Happy New Year, Дима!"},
		{"2027-01-10T19:00:00Z", "ru", ""},
		{"2027-12-30T12:00:00Z", "ru", ""},
	} {
		now, err := time.Parse(time.RFC3339, tc.at)
		if err != nil {
			t.Fatal(err)
		}
		text, button := newYearGreeting(now, "Дима", tc.lang)
		if tc.want == "" {
			if text != "" || button != "" {
				t.Errorf("unexpected campaign at %s", tc.at)
			}
		} else if !strings.Contains(text, tc.want) || !strings.Contains(text, "SruNal v0.5.4") || button == "" {
			t.Errorf("unexpected greeting at %s: %s", tc.at, text)
		}
	}
}

func TestBotStartPayloadOpensRequestedApp(t *testing.T) {
	sender := &recorder{}
	h := NewHandler(sender, "test-secret", "https://srunal.example/", "srunal_bot")
	update := strings.Replace(startUpdate, `"/start"`, `"/start@srunal_bot split_debts_42"`, 1)
	if code := post(t, h, "test-secret", update).Code; code != 200 {
		t.Fatal(code)
	}
	if got := sender.sent[0].ReplyMarkup.InlineKeyboard[0][0].WebApp.URL; got != "https://srunal.example/?srunal_start=split_debts_42" {
		t.Fatal(got)
	}
}

// TestWrongSecretIsRejected: without the header anyone could post updates.
func TestWrongSecretIsRejected(t *testing.T) {
	sender := &recorder{}
	h := newHandler(sender)

	if code := post(t, h, "", startUpdate).Code; code != http.StatusUnauthorized {
		t.Fatalf("no secret: got %d, want 401", code)
	}
	if code := post(t, h, "wrong", startUpdate).Code; code != http.StatusUnauthorized {
		t.Fatalf("wrong secret: got %d, want 401", code)
	}
	if len(sender.sent) != 0 {
		t.Fatal("a rejected update must not send anything")
	}
}

// TestGroupMessageIsIgnored: the bot is a private-chat door, not a group bot.
func TestGroupMessageIsIgnored(t *testing.T) {
	sender := &recorder{}
	groupUpdate := `{"update_id":2,"message":{"message_id":2,"date":1700000000,
"chat":{"id":-100,"type":"group"},"from":{"id":42,"is_bot":false,"first_name":"Дима"},
"text":"/start"}}`

	if code := post(t, newHandler(sender), "test-secret", groupUpdate).Code; code != http.StatusOK {
		t.Fatalf("status: got %d, want 200", code)
	}
	if len(sender.sent) != 0 {
		t.Fatal("a group message must not be answered")
	}
}

// TestCommandWithMentionIsHandled: /start@srunal_bot is the same command.
func TestCommandWithMentionIsHandled(t *testing.T) {
	sender := &recorder{}
	mentioned := strings.Replace(startUpdate, `"/start"`, `"/start@srunal_bot"`, 1)

	if code := post(t, newHandler(sender), "test-secret", mentioned).Code; code != http.StatusOK {
		t.Fatalf("status: got %d", code)
	}
	if len(sender.sent) != 1 {
		t.Fatalf("expected one message, got %d", len(sender.sent))
	}
}

// TestSendFailureStillAcknowledges: a failed reply must not make Telegram retry
// the same greeting forever.
func TestSendFailureStillAcknowledges(t *testing.T) {
	sender := &recorder{err: &telegram.APIError{Description: "Forbidden: bot was blocked by the user"}}
	response := post(t, newHandler(sender), "test-secret", startUpdate)

	if response.Code != http.StatusOK {
		t.Fatalf("status: got %d, want 200 even when the send fails", response.Code)
	}
}

// TestDisabledWithoutSecret: no secret means no route at all.
func TestDisabledWithoutSecret(t *testing.T) {
	h := NewHandler(&recorder{}, "", "https://t.me/x", "x")
	if h.Enabled() {
		t.Fatal("a handler without a secret must not be enabled")
	}

	mux := http.NewServeMux()
	h.Register(mux)
	request := httptest.NewRequest(http.MethodPost, "/bot/webhook", strings.NewReader(startUpdate))
	response := httptest.NewRecorder()
	mux.ServeHTTP(response, request)

	if response.Code != http.StatusNotFound {
		t.Fatalf("unregistered route: got %d, want 404", response.Code)
	}
}

// TestMalformedUpdateIsRejected: broken JSON is a bad request, not a crash.
func TestMalformedUpdateIsRejected(t *testing.T) {
	if code := post(t, newHandler(&recorder{}), "test-secret", "{not json").Code; code != http.StatusBadRequest {
		t.Fatalf("status: got %d, want 400", code)
	}
}

// TestResponseIsJSON keeps the contract the webhook needs: Telegram only needs
// a 2xx, but a JSON body makes the route debuggable.
func TestResponseIsJSON(t *testing.T) {
	response := post(t, newHandler(&recorder{}), "test-secret", startUpdate)
	var payload map[string]bool
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatalf("body is not JSON: %v", err)
	}
	if !payload["ok"] {
		t.Fatalf("body: got %v", payload)
	}
}
