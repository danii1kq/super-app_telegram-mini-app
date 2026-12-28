package bot

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/danii1kq/srunal/internal/platform/telegram"
)

type fullRecorder struct {
	sent    []telegram.SendMessageRequest
	answers []struct {
		id    string
		text  string
		alert bool
	}
	edits []struct {
		chatID    int64
		messageID int64
		markup    *telegram.InlineMarkup
	}
}

func (r *fullRecorder) SendMessage(_ context.Context, req telegram.SendMessageRequest) (int64, error) {
	r.sent = append(r.sent, req)
	return int64(len(r.sent)), nil
}

func (r *fullRecorder) AnswerCallbackQuery(_ context.Context, callbackID, text string, showAlert bool) error {
	r.answers = append(r.answers, struct {
		id    string
		text  string
		alert bool
	}{id: callbackID, text: text, alert: showAlert})
	return nil
}

func (r *fullRecorder) EditMessageReplyMarkup(_ context.Context, chatID, messageID int64, markup *telegram.InlineMarkup) error {
	r.edits = append(r.edits, struct {
		chatID    int64
		messageID int64
		markup    *telegram.InlineMarkup
	}{chatID: chatID, messageID: messageID, markup: markup})
	return nil
}

const forumstToken = "0123456789abcdef0123456789abcdef"

func forumstUpdate(text string) string {
	return `{"update_id":10,"message":{"message_id":10,"date":1700000000,` +
		`"chat":{"id":42,"type":"private"},"from":{"id":42,"is_bot":false,"first_name":"Дима","username":"dima"},` +
		`"text":"` + text + `"}}`
}

func postWith(t *testing.T, h *Handler, body string) int {
	t.Helper()
	mux := http.NewServeMux()
	h.Register(mux)
	request := httptest.NewRequest(http.MethodPost, "/bot/webhook", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Telegram-Bot-Api-Secret-Token", "test-secret")
	response := httptest.NewRecorder()
	mux.ServeHTTP(response, request)
	return response.Code
}

func TestForumstStartShowsPromptAndCallbackButtons(t *testing.T) {
	var gotStart string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/internal/telegram/lookup" {
			t.Fatalf("unexpected path %s", r.URL.Path)
		}
		if r.Header.Get("X-Forumst-Bot-Secret") != "forumst-secret" {
			t.Fatalf("secret header: %q", r.Header.Get("X-Forumst-Bot-Secret"))
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		gotStart = body["start"]
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"challenge_id":"challenge","purpose":"login","title":"Вход в FORUMST",` +
			`"detail":"Подтвердите вход в браузере.","nickname":"alice","expires_at":"2026-12-19T12:00:00.000Z",` +
			`"confirm_label":"Подтвердить","deny_label":"Отклонить"}`))
	}))
	defer server.Close()

	recorder := &fullRecorder{}
	handler := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
	handler.SetForumst(NewForumstClient(server.URL, "forumst-secret"))

	if code := postWith(t, handler, forumstUpdate("/start FORUMST"+forumstToken)); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if gotStart != "FORUMST"+forumstToken {
		t.Fatalf("lookup start: %q", gotStart)
	}
	if len(recorder.sent) != 1 {
		t.Fatalf("sent %d messages", len(recorder.sent))
	}
	message := recorder.sent[0]
	if message.ChatID != 42 {
		t.Fatalf("chat %d", message.ChatID)
	}
	for _, part := range []string{"FORUMST · Вход в FORUMST", "Подтвердите вход", "Профиль: alice", "отклоните его"} {
		if !strings.Contains(message.Text, part) {
			t.Fatalf("text %q missing %q", message.Text, part)
		}
	}
	if message.ReplyMarkup == nil || len(message.ReplyMarkup.InlineKeyboard) != 1 || len(message.ReplyMarkup.InlineKeyboard[0]) != 2 {
		t.Fatalf("reply markup: %+v", message.ReplyMarkup)
	}
	confirm := message.ReplyMarkup.InlineKeyboard[0][0]
	deny := message.ReplyMarkup.InlineKeyboard[0][1]
	if confirm.CallbackData != "fs:c:"+forumstToken || deny.CallbackData != "fs:d:"+forumstToken {
		t.Fatalf("callback data: %+v %+v", confirm, deny)
	}
	if confirm.WebApp != nil || confirm.URL != "" {
		t.Fatalf("FORUMST prompt must not open another app: %+v", confirm)
	}
}

func callbackUpdate(data string) string {
	return `{"update_id":11,"callback_query":{"id":"cb1","from":{"id":42,"username":"dima","first_name":"Дима"},` +
		`"message":{"message_id":5,"chat":{"id":42,"type":"private"}},"data":"` + data + `"}}`
}

func TestForumstCallbackDecisionAnswersAndRemovesButtons(t *testing.T) {
	var got map[string]any
	status := http.StatusOK
	responseBody := `{"ok":true,"state":"confirmed","outcome":"confirmed","already":false}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/internal/telegram/decision" {
			t.Fatalf("unexpected path %s", r.URL.Path)
		}
		if r.Header.Get("X-Forumst-Bot-Secret") != "forumst-secret" {
			t.Fatalf("secret header %q", r.Header.Get("X-Forumst-Bot-Secret"))
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(responseBody))
	}))
	defer server.Close()

	recorder := &fullRecorder{}
	handler := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
	handler.SetForumst(NewForumstClient(server.URL, "forumst-secret"))

	if code := postWith(t, handler, callbackUpdate("fs:c:"+forumstToken)); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if got["start"] != "FORUMST"+forumstToken || got["telegram_id"] != float64(42) ||
		got["telegram_username"] != "dima" || got["decision"] != "confirm" {
		t.Fatalf("decision body: %+v", got)
	}
	if len(recorder.answers) != 1 {
		t.Fatalf("answers: %+v", recorder.answers)
	}
	if recorder.answers[0].id != "cb1" || recorder.answers[0].text != "Подтверждено" || recorder.answers[0].alert {
		t.Fatalf("answer: %+v", recorder.answers[0])
	}
	if len(recorder.edits) != 1 || recorder.edits[0].chatID != 42 || recorder.edits[0].messageID != 5 {
		t.Fatalf("edits: %+v", recorder.edits)
	}
	if recorder.edits[0].markup == nil || len(recorder.edits[0].markup.InlineKeyboard) != 0 {
		t.Fatalf("keyboard must be removed: %+v", recorder.edits[0].markup)
	}
	if len(recorder.sent) != 0 {
		t.Fatalf("callback must not send a new greeting: %+v", recorder.sent)
	}

	// Repeated decision is idempotent.
	responseBody = `{"ok":true,"state":"confirmed","outcome":"confirmed","already":true}`
	if code := postWith(t, handler, callbackUpdate("fs:c:"+forumstToken)); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if recorder.answers[len(recorder.answers)-1].text != "Этот запрос уже обработан." {
		t.Fatalf("duplicate answer: %+v", recorder.answers[len(recorder.answers)-1])
	}

	// Expired request gets a clear answer without removing state.
	status = http.StatusGone
	responseBody = `{"error":"Запрос уже обработан или истёк","code":"challenge_expired"}`
	answersBefore := len(recorder.answers)
	editsBefore := len(recorder.edits)
	if code := postWith(t, handler, callbackUpdate("fs:d:"+forumstToken)); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if len(recorder.answers) != answersBefore+1 || recorder.answers[len(recorder.answers)-1].text != "Запрос уже обработан или истёк." {
		t.Fatalf("expired answer: %+v", recorder.answers)
	}
	if len(recorder.edits) != editsBefore {
		t.Fatalf("expired callback must not edit keyboard")
	}
}

func TestForumstMalformedAndGroupCallbacksAreRejectedSafely(t *testing.T) {
	recorder := &fullRecorder{}
	handler := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
	handler.SetForumst(NewForumstClient("http://127.0.0.1:1", "secret"))

	if code := postWith(t, handler, callbackUpdate("fs:x:"+forumstToken)); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if len(recorder.answers) != 1 || recorder.answers[0].text != "Некорректная кнопка FORUMST." || !recorder.answers[0].alert {
		t.Fatalf("malformed answer: %+v", recorder.answers)
	}

	groupCallback := `{"update_id":12,"callback_query":{"id":"cb2","from":{"id":42,"username":"dima"},` +
		`"message":{"message_id":6,"chat":{"id":-100,"type":"group"}},"data":"fs:c:` + forumstToken + `"}}`
	before := len(recorder.answers)
	if code := postWith(t, handler, groupCallback); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if len(recorder.answers) != before {
		t.Fatalf("group callback must be ignored: %+v", recorder.answers)
	}

	disabled := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
	if code := postWith(t, disabled, callbackUpdate("fs:c:"+forumstToken)); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if recorder.answers[len(recorder.answers)-1].text != "Интеграция FORUMST выключена." {
		t.Fatalf("disabled answer: %+v", recorder.answers[len(recorder.answers)-1])
	}
}

func TestNormalStartAndMiniAppAreUnchangedWithForumstConfigured(t *testing.T) {
	recorder := &fullRecorder{}
	handler := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
	handler.SetForumst(NewForumstClient("http://127.0.0.1:1", "secret"))

	if code := postWith(t, handler, startUpdate); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if len(recorder.sent) != 1 {
		t.Fatalf("sent %d", len(recorder.sent))
	}
	message := recorder.sent[0]
	if !strings.Contains(message.Text, "SruNal") || message.ReplyMarkup == nil {
		t.Fatalf("normal SruNal greeting changed: %+v", message)
	}
	button := message.ReplyMarkup.InlineKeyboard[0][0]
	if button.WebApp == nil || button.WebApp.URL != "https://srunal.example/" {
		t.Fatalf("SruNal mini app button changed: %+v", button)
	}
}

func TestForumstPayloadIgnoresNonStartMessages(t *testing.T) {
	lookups := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lookups++
		http.Error(w, "must not be called", http.StatusInternalServerError)
	}))
	defer server.Close()
	recorder := &fullRecorder{}
	handler := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
	handler.SetForumst(NewForumstClient(server.URL, "forumst-secret"))

	for _, text := range []string{"привет FORUMST" + forumstToken, "/app FORUMST" + forumstToken, "/menu FORUMST" + forumstToken} {
		if code := postWith(t, handler, forumstUpdate(text)); code != http.StatusOK {
			t.Fatalf("status %d", code)
		}
	}
	if lookups != 0 {
		t.Fatalf("FORUMST lookup called %d times outside /start", lookups)
	}
	if len(recorder.sent) != 3 {
		t.Fatalf("sent %d messages", len(recorder.sent))
	}
	for _, message := range recorder.sent {
		if strings.Contains(message.Text, "FORUMST") {
			t.Fatalf("non-start message leaked FORUMST prompt: %+v", message)
		}
		if message.ReplyMarkup == nil || message.ReplyMarkup.InlineKeyboard[0][0].WebApp == nil {
			t.Fatalf("expected the normal SruNal Mini App greeting: %+v", message)
		}
		if message.ReplyMarkup.InlineKeyboard[0][0].WebApp.URL != "https://srunal.example/" {
			t.Fatal("FORUMST challenge included in Mini App URL")
		}
	}
}

func TestForumstRejectsRedirectAndInvalidReplies(t *testing.T) {
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("redirect followed outside FORUMST")
	}))
	defer target.Close()
	for _, reply := range []string{"redirect", "", "null", "{}", `{"ok":false,"state":"confirmed"}`, `{"ok":true,"state":"pending"}`} {
		t.Run(reply, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if reply == "redirect" {
					http.Redirect(w, r, target.URL, http.StatusTemporaryRedirect)
					return
				}
				_, _ = w.Write([]byte(reply))
			}))
			defer server.Close()
			recorder := &fullRecorder{}
			handler := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
			handler.SetForumst(NewForumstClient(server.URL, "forumst-secret"))
			postWith(t, handler, forumstUpdate("/start FORUMST"+forumstToken))
			postWith(t, handler, callbackUpdate("fs:c:"+forumstToken))
			if len(recorder.sent) != 1 || recorder.sent[0].ReplyMarkup != nil {
				t.Fatal("offered to confirm an invalid prompt")
			}
			if len(recorder.answers) != 1 || !recorder.answers[0].alert || len(recorder.edits) != 0 {
				t.Fatal("reported an unacknowledged decision as successful")
			}
		})
	}
}

func TestForumstLookupFailureShowsServiceMessage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusInternalServerError)
	}))
	defer server.Close()
	recorder := &fullRecorder{}
	handler := NewHandler(recorder, "test-secret", "https://srunal.example/", "srunal_bot")
	handler.SetForumst(NewForumstClient(server.URL, "forumst-secret"))
	if code := postWith(t, handler, forumstUpdate("/start FORUMST"+forumstToken)); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if len(recorder.sent) != 1 || !strings.Contains(recorder.sent[0].Text, "FORUMST временно недоступен") {
		t.Fatalf("failure prompt: %+v", recorder.sent)
	}
	if recorder.sent[0].ReplyMarkup != nil {
		t.Fatalf("failed lookup must not show buttons")
	}
}
