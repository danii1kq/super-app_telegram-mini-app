package bot

import (
	"context"
	"strings"
	"testing"
)

type bindRecorder struct {
	*recorder
	deleted int
}

func (s *bindRecorder) DeleteMessage(context.Context, int64, int64) error { s.deleted++; return nil }

type binderRecorder struct {
	chat             int64
	handle, password string
}

func (b *binderRecorder) BindOperator(_ context.Context, chat int64, handle, password string) error {
	b.chat, b.handle, b.password = chat, handle, password
	return nil
}

func TestBindUsesVerifiedPrivateChatAndDoesNotEchoPassword(t *testing.T) {
	sender := &bindRecorder{recorder: &recorder{}}
	binder := &binderRecorder{}
	h := NewHandler(sender, "test-secret", "https://srunal.example/", "srunal_bot")
	h.SetOperatorBinder(binder)
	message := strings.Replace(startUpdate, `"/start"`, `"/bind @owner test-password-very-long"`, 1)
	if code := post(t, h, "wrong-secret", message).Code; code != 401 || binder.chat != 0 {
		t.Fatal("unverified update bound operator")
	}
	if code := post(t, h, "test-secret", message).Code; code != 200 || binder.chat != 42 || binder.handle != "@owner" || binder.password != "test-password-very-long" {
		t.Fatal("private operator bind failed")
	}
	if sender.deleted != 1 || len(sender.sent) != 1 || strings.Contains(sender.sent[0].Text, binder.password) {
		t.Fatal("sensitive command was kept or echoed")
	}
	message = strings.Replace(message, `"from":{"id":42`, `"from":{"id":43`, 1)
	binder.chat = 0
	post(t, h, "test-secret", message)
	if binder.chat != 0 {
		t.Fatal("chat identity mismatch allowed")
	}
}
