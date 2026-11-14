package tgbot

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	"github.com/srunal/srunal-go/internal/config"
)

func TestOutboxOnlyNeverStartsPolling(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	bot := New(nil, &config.Config{Bot: config.TelegramConfig{OutboxOnly: true}}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err := bot.Run(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("delivery mode tried to connect or poll: %v", err)
	}
}
