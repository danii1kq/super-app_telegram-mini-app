// Package bot answers the messages a person sends to the SruNal bot.
//
// The Mini App itself is a web app: the bot exists to open it and to say hello.
// Everything else (debts, receipts, notifications) is delivered by the worker,
// which has its own outbox; this handler never touches money or content.
package bot

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"log/slog"
	"net/http"
	neturl "net/url"
	"regexp"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

// Sender is the Bot API surface the handler needs. A test double implements it.
type Sender interface {
	SendMessage(ctx context.Context, req telegram.SendMessageRequest) (int64, error)
}

type OperatorBinder interface {
	BindOperator(context.Context, int64, string, string) error
}

// CallbackAnswerer is implemented by the Bot API client; tests may omit it.
type CallbackAnswerer interface {
	AnswerCallbackQuery(ctx context.Context, callbackID, text string, showAlert bool) error
}

// MessageEditor removes inline buttons after a callback decision.
type MessageEditor interface {
	EditMessageReplyMarkup(ctx context.Context, chatID, messageID int64, markup *telegram.InlineMarkup) error
}

// Handler answers Telegram updates.
type Handler struct {
	bot Sender
	// secret is the value Telegram echoes in X-Telegram-Bot-Api-Secret-Token.
	// An empty secret disables the route: without it anyone could post updates.
	secret string
	// appURL is the HTTPS Mini App address or a configured Telegram app link.
	appURL string
	// botName is used for the plain t.me link when appURL is empty.
	botName       string
	binder        OperatorBinder
	forward       func(context.Context, int64, int64, string, string) (string, string, error)
	chatAvailable func(context.Context, int64) error
	forumst       *ForumstClient
}

func (h *Handler) SetForumst(client *ForumstClient) { h.forumst = client }

func (h *Handler) SetOperatorBinder(binder OperatorBinder) { h.binder = binder }

func (h *Handler) SetChatAvailable(callback func(context.Context, int64) error) {
	h.chatAvailable = callback
}

func (h *Handler) SetCalendarForward(forward func(context.Context, int64, int64, string, string) (string, string, error)) {
	h.forward = forward
}

func NewHandler(bot Sender, secret, appURL, botName string) *Handler {
	return &Handler{bot: bot, secret: secret, appURL: appURL, botName: botName}
}

// Enabled reports whether the route should be mounted at all.
func (h *Handler) Enabled() bool {
	return h.bot != nil && h.secret != ""
}

func (h *Handler) Register(mux *http.ServeMux) {
	if !h.Enabled() {
		return
	}
	mux.HandleFunc("POST /bot/webhook", h.update)
}

// update is the subset of a Telegram update this bot understands.
type update struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		MessageID int64 `json:"message_id"`
		Chat      struct {
			ID   int64  `json:"id"`
			Type string `json:"type"`
		} `json:"chat"`
		From *struct {
			ID        int64  `json:"id"`
			FirstName string `json:"first_name"`
			Username  string `json:"username"`
			Language  string `json:"language_code"`
		} `json:"from"`
		Text               string           `json:"text"`
		Caption            string           `json:"caption"`
		ForwardOrigin      json.RawMessage  `json:"forward_origin"`
		WriteAccessAllowed *json.RawMessage `json:"write_access_allowed"`
	} `json:"message"`
	CallbackQuery *struct {
		ID   string `json:"id"`
		From *struct {
			ID           int64  `json:"id"`
			Username     string `json:"username"`
			FirstName    string `json:"first_name"`
			LanguageCode string `json:"language_code"`
		} `json:"from"`
		Message *struct {
			MessageID int64 `json:"message_id"`
			Chat      struct {
				ID   int64  `json:"id"`
				Type string `json:"type"`
			} `json:"chat"`
		} `json:"message"`
		Data string `json:"data"`
	} `json:"callback_query"`
}

// update answers one update.
//
// Telegram retries a webhook that does not answer 2xx, so every handled case
// returns 200 even when the reply itself failed: a repeated greeting is worse
// than a missing one.
func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Telegram-Bot-Api-Secret-Token")), []byte(h.secret)) != 1 {
		httpapi.WriteError(w, httpapi.Unauthorized("Неверный webhook"))
		return
	}

	var body update
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("update", "Некорректное обновление"))
		return
	}

	if body.CallbackQuery != nil {
		h.handleCallback(r.Context(), body.CallbackQuery)
		httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}

	if body.Message == nil || body.Message.Chat.Type != "private" {
		// Groups and channels are not a supported surface for this bot.
		httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	if h.forward != nil && len(body.Message.ForwardOrigin) > 0 && string(body.Message.ForwardOrigin) != "null" {
		h.calendarForward(r.Context(), body)
		httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}

	text := strings.TrimSpace(body.Message.Text)
	parts := strings.Fields(text)
	launch := ""
	if len(parts) > 1 && regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`).MatchString(parts[1]) {
		launch = parts[1]
	}
	if len(parts) > 0 {
		text = parts[0]
	}
	// A command may carry a mention: /start@srunal_bot.
	if index := strings.IndexByte(text, '@'); index > 0 {
		text = text[:index]
	}
	if h.chatAvailable != nil && (text == "/start" || body.Message.WriteAccessAllowed != nil) &&
		body.Message.From != nil && body.Message.From.ID == body.Message.Chat.ID {
		if err := h.chatAvailable(r.Context(), body.Message.Chat.ID); err != nil {
			httpapi.WriteError(w, httpapi.Internal(err))
			return
		}
	}
	if body.Message.WriteAccessAllowed != nil {
		httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	if strings.HasPrefix(launch, "FORUMST") {
		if text == "/start" && h.forumst.Enabled() {
			h.forumstStart(r.Context(), body.Message.Chat.ID, launch)
			httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}
		// A one-time FORUMST challenge is never a Mini App launch parameter.
		launch = ""
	}

	switch text {
	case "/bind":
		h.bindOperator(r.Context(), body, parts)
	case "/start", "/app", "/menu":
		if text == "/start" && len(parts) == 1 && body.Message.From != nil {
			from := body.Message.From
			if greeting, button := newYearGreeting(time.Now(), from.FirstName, from.Language); greeting != "" {
				h.openApp(r.Context(), body.Message.Chat.ID, greeting, button)
				break
			}
		}
		h.greet(r.Context(), body.Message.Chat.ID, body.Message.From, launch)
	default:
		// Any other message gets the same door: the app is the product.
		h.greet(r.Context(), body.Message.Chat.ID, body.Message.From)
	}

	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func validForumstStart(start string) bool {
	if len(start) < len("FORUMST")+32 || len(start) > 64 || !strings.HasPrefix(start, "FORUMST") {
		return false
	}
	for _, ch := range start[len("FORUMST"):] {
		if !((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F')) {
			return false
		}
	}
	return len(start) == len("FORUMST")+32
}

func (h *Handler) forumstStart(ctx context.Context, chatID int64, start string) {
	text := "Не удалось открыть запрос FORUMST. Попробуйте начать заново на сайте."
	var keyboard [][]telegram.InlineButton
	if validForumstStart(start) {
		prompt, status, err := h.forumst.Lookup(ctx, start)
		switch {
		case err != nil && status == http.StatusGone:
			text = "Запрос FORUMST уже обработан или истёк. Начните действие заново на сайте."
		case err != nil && status == http.StatusNotFound:
			text = "Запрос FORUMST не найден. Начните действие заново на сайте."
		case err != nil:
			slog.Warn("bot: forumst lookup failed", "err", err)
			text = "Сервис FORUMST временно недоступен. Попробуйте ещё раз позже."
		case prompt != nil:
			text = "FORUMST · " + prompt.Title + "\n\n" + prompt.Detail
			if strings.TrimSpace(prompt.Nickname) != "" {
				text += "\n\nПрофиль: " + prompt.Nickname
			}
			text += "\n\nЕсли вы не отправляли этот запрос на сайте FORUMST, отклоните его."
			confirm := prompt.Confirm
			if confirm == "" {
				confirm = "Подтвердить"
			}
			deny := prompt.Deny
			if deny == "" {
				deny = "Отклонить"
			}
			token := strings.TrimPrefix(start, "FORUMST")
			keyboard = [][]telegram.InlineButton{{
				{Text: confirm, CallbackData: "fs:c:" + token},
				{Text: deny, CallbackData: "fs:d:" + token},
			}}
		}
	}
	request := telegram.SendMessageRequest{ChatID: chatID, Text: text}
	if len(keyboard) > 0 {
		request.ReplyMarkup = &telegram.InlineMarkup{InlineKeyboard: keyboard}
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if _, err := h.bot.SendMessage(ctx, request); err != nil {
		slog.Warn("bot: forumst prompt failed", "err", err)
	}
}

func (h *Handler) answerCallback(ctx context.Context, callbackID, text string, alert bool) {
	if answerer, ok := h.bot.(CallbackAnswerer); ok {
		if err := answerer.AnswerCallbackQuery(ctx, callbackID, text, alert); err != nil {
			slog.Warn("bot: answer callback failed", "err", err)
		}
	}
}

func (h *Handler) handleCallback(ctx context.Context, callback *struct {
	ID   string `json:"id"`
	From *struct {
		ID           int64  `json:"id"`
		Username     string `json:"username"`
		FirstName    string `json:"first_name"`
		LanguageCode string `json:"language_code"`
	} `json:"from"`
	Message *struct {
		MessageID int64 `json:"message_id"`
		Chat      struct {
			ID   int64  `json:"id"`
			Type string `json:"type"`
		} `json:"chat"`
	} `json:"message"`
	Data string `json:"data"`
}) {
	if callback == nil || callback.From == nil || callback.Message == nil ||
		callback.Message.Chat.Type != "private" || callback.From.ID != callback.Message.Chat.ID {
		return
	}
	data := strings.TrimSpace(callback.Data)
	if !strings.HasPrefix(data, "fs:") {
		h.answerCallback(ctx, callback.ID, "Кнопка устарела.", true)
		return
	}
	if h.forumst == nil || !h.forumst.Enabled() {
		h.answerCallback(ctx, callback.ID, "Интеграция FORUMST выключена.", true)
		return
	}
	parts := strings.Split(data, ":")
	if len(parts) != 3 || (parts[1] != "c" && parts[1] != "d") {
		h.answerCallback(ctx, callback.ID, "Некорректная кнопка FORUMST.", true)
		return
	}
	start := "FORUMST" + parts[2]
	if !validForumstStart(start) {
		h.answerCallback(ctx, callback.ID, "Некорректная кнопка FORUMST.", true)
		return
	}
	decision := "confirm"
	if parts[1] == "d" {
		decision = "deny"
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	result, status, err := h.forumst.Decision(ctx, start, callback.From.ID, callback.From.Username, decision)
	text := "Готово."
	alert := false
	switch {
	case err != nil && status == http.StatusGone:
		text = "Запрос уже обработан или истёк."
	case err != nil && status == http.StatusConflict:
		text = "Запрос уже обработан другим действием."
	case err != nil && (status == http.StatusUnauthorized || status == http.StatusNotFound):
		text = "Запрос не найден."
	case err != nil:
		slog.Warn("bot: forumst decision failed", "err", err)
		text = "Сервис FORUMST временно недоступен. Попробуйте ещё раз."
		alert = true
	case result != nil:
		if result.Already {
			text = "Этот запрос уже обработан."
		} else if result.State == "confirmed" {
			text = "Подтверждено"
		} else if result.State == "denied" {
			text = "Отклонено"
		}
		if editor, ok := h.bot.(MessageEditor); ok && (result.State == "confirmed" || result.State == "denied" || result.Already) {
			if err := editor.EditMessageReplyMarkup(ctx, callback.Message.Chat.ID, callback.Message.MessageID, &telegram.InlineMarkup{InlineKeyboard: [][]telegram.InlineButton{}}); err != nil {
				slog.Warn("bot: edit forumst message failed", "err", err)
			}
		}
	}
	h.answerCallback(ctx, callback.ID, text, alert)
}

// The release greeting is a reply to a plain /start. Telegram provides no device time zone.
func newYearGreeting(now time.Time, name, lang string) (string, string) {
	local := now.In(time.FixedZone("Almaty", 5*60*60))
	before := local.Year() == 2026 && local.Month() == time.December && local.Day() >= 28
	if !before && !(local.Year() == 2027 && local.Month() == time.January && local.Day() <= 10) {
		return "", ""
	}
	if name = strings.TrimSpace(name); name != "" {
		name = ", " + name
	}
	switch strings.SplitN(lang, "-", 2)[0] {
	case "kk":
		title := "Жаңа жылыңызбен"
		if before {
			title = "Келе жатқан Жаңа жылыңызбен"
		}
		return title + name + "! 🎄\n\nЖаңа жылда достарыңызбен жиі кездесіп, қуанышты сәттеріңіз көп болсын!\n\nSruNal v0.5.4 шықты. «Бүгін» бөліміндегі қысқы ашықхатты көріңіз.", "SruNal ашу"
	case "en":
		return "Happy New Year" + name + "! 🎄\n\nHere's to more time with friends in 2027!\n\nSruNal v0.5.4 is here. Open Today to see your winter postcard.", "Open SruNal"
	default:
		title := "С Новым годом"
		if before {
			title = "С наступающим"
		}
		return title + name + "! 🎄\n\nЖелаем в новом году почаще собираться с друзьями и пореже переносить встречи на потом.\n\nУ нас вышло обновление SruNal v0.5.4. Загляни в «Сегодня», там тебя ждёт зимняя открытка.", "Открыть SruNal"
	}
}

// greet sends the welcome message with the button that opens the Mini App.
func (h *Handler) greet(ctx context.Context, chatID int64, from *struct {
	ID        int64  `json:"id"`
	FirstName string `json:"first_name"`
	Username  string `json:"username"`
	Language  string `json:"language_code"`
}, launch ...string) {
	name := "друг"
	if from != nil && strings.TrimSpace(from.FirstName) != "" {
		name = strings.TrimSpace(from.FirstName)
	}

	text := "Привет, " + name + "!\n\n" +
		"SruNal это супер-приложение: лента, календарь, заметки, расходы, игры и знакомства.\n\n" +
		"Открой приложение кнопкой ниже."

	h.openApp(ctx, chatID, text, "Открыть SruNal", launch...)
}

func (h *Handler) calendarForward(ctx context.Context, body update) {
	message := body.Message
	if message.From == nil || message.From.ID != message.Chat.ID {
		return
	}
	text := strings.TrimSpace(message.Text)
	if text == "" {
		text = strings.TrimSpace(message.Caption)
	}
	lang, _, _ := strings.Cut(message.From.Language, "-")
	if text == "" {
		h.openApp(ctx, message.Chat.ID, "Перешлите текст или сообщение с подписью, чтобы открыть черновик события.", "Открыть SruNal")
		return
	}
	launch, lang, err := h.forward(ctx, message.From.ID, body.UpdateID, text, lang)
	if err != nil {
		slog.Warn("bot: cannot save calendar draft", "err", err)
		return
	}
	if launch == "" {
		return
	}
	reply, button := "Проверьте черновик и сохраните событие в календаре.", "Открыть в календаре"
	switch lang {
	case "en":
		reply, button = "Review the draft and save the event in your calendar.", "Open in calendar"
	case "kk":
		reply, button = "Нобайды тексеріп, оқиғаны күнтізбеге сақтаңыз.", "Күнтізбеде ашу"
	}
	h.openApp(ctx, message.Chat.ID, reply, button, launch)
}

func (h *Handler) openApp(ctx context.Context, chatID int64, text, label string, launch ...string) {
	request := telegram.SendMessageRequest{ChatID: chatID, Text: text}

	url := h.appURL
	if url == "" && h.botName != "" {
		url = telegram.MiniAppURL(h.botName, "")
	}
	if url != "" {
		button := telegram.InlineButton{Text: label}
		if strings.HasPrefix(url, "https://t.me/") {
			button.URL = url
			if len(launch) > 0 && strings.Contains(strings.TrimPrefix(url, "https://t.me/"), "/") {
				if link := telegram.DeepLink(url, launch[0]); link != "" {
					button.URL = link
				}
			}
		} else {
			if len(launch) > 0 && launch[0] != "" {
				address, err := neturl.Parse(url)
				if err == nil {
					query := address.Query()
					query.Set("srunal_start", launch[0])
					address.RawQuery = query.Encode()
					url = address.String()
				}
			}
			button.WebApp = &telegram.WebAppInfo{URL: url}
		}
		request.ReplyMarkup = &telegram.InlineMarkup{
			InlineKeyboard: [][]telegram.InlineButton{{
				button,
			}},
		}
	}

	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	if _, err := h.bot.SendMessage(ctx, request); err != nil {
		// The person sees nothing, but the update is still acknowledged: a retry
		// would send the same greeting again.
		slog.Warn("bot: greet failed", "err", err)
	}
}
