package bot

import (
	"context"
	"time"

	"github.com/danii1kq/srunal/internal/platform/telegram"
)

func (h *Handler) bindOperator(ctx context.Context, body update, parts []string) {
	message := body.Message
	if message.From == nil || message.From.ID != message.Chat.ID {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if cleaner, ok := h.bot.(interface {
		DeleteMessage(context.Context, int64, int64) error
	}); ok {
		_ = cleaner.DeleteMessage(ctx, message.Chat.ID, message.MessageID)
	}
	text := "Формат: /bind @owner пароль"
	if len(parts) == 3 && len(parts[1]) <= 64 && len(parts[2]) >= 12 && len(parts[2]) <= 256 {
		text = "Панель оператора пока недоступна."
		if h.binder != nil {
			if err := h.binder.BindOperator(ctx, message.Chat.ID, parts[1], parts[2]); err != nil {
				text = err.Error()
			} else {
				text = "Чат привязан к оператору. Откройте Docgen заново, затем панель оператора."
			}
		}
	}
	_, _ = h.bot.SendMessage(ctx, telegram.SendMessageRequest{ChatID: message.Chat.ID, Text: text})
}
