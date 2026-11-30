package sruzen

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
)

type capturingMemoryProvider struct {
	TestProvider
	last GenerateRequest
}

func (p *capturingMemoryProvider) Generate(ctx context.Context, request GenerateRequest) (string, error) {
	p.last = request
	return p.TestProvider.Generate(ctx, request)
}

func TestChatMemoryRequiresConfirmationAndForgetsDeletedSource(t *testing.T) {
	provider := &capturingMemoryProvider{}
	f := newZenFixture(t, provider)
	accept(t, f, 2)
	s := f.service
	ctx := context.Background()
	first, err := s.createSession(ctx, 2, "First")
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.createSession(ctx, 2, "Second")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.updateMemory(ctx, 2, memoryUpdate{Action: "enable"}); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 10; i++ {
		_, err := s.sendToSession(ctx, 2, first.ID, fmt.Sprintf("memory-%d", i), "I prefer short replies", "en")
		if err != nil {
			t.Fatalf("send %d: %v", i, err)
		}
	}
	s.scanMemory(ctx)
	state, err := s.getMemory(ctx, 2)
	if err != nil || state.Draft != "Prefers short replies." || state.Summary != "" {
		t.Fatalf("unexpected memory before approval: %+v %v", state, err)
	}
	_, err = s.sendToSession(ctx, 2, second.ID, "before-approval", "Hello", "en")
	if err != nil {
		t.Fatal(err)
	}
	if containsMemoryPrompt(provider.last, "Prefers short replies.") {
		t.Fatal("unapproved memory was sent")
	}
	_, err = s.updateMemory(ctx, 2, memoryUpdate{Action: "approve", Revision: state.Revision - 1})
	if err == nil {
		t.Fatal("stale approval accepted")
	}
	_, err = s.updateMemory(ctx, 2, memoryUpdate{Action: "approve", Revision: state.Revision, Summary: "My password is a secret"})
	if err == nil {
		t.Fatal("sensitive memory accepted")
	}
	confirmed, err := s.updateMemory(ctx, 2, memoryUpdate{Action: "approve", Revision: state.Revision})
	if err != nil || confirmed.Summary == "" || confirmed.Draft != "" {
		t.Fatalf("unexpected approved memory: %+v %v", confirmed, err)
	}
	_, err = s.sendToSession(ctx, 2, second.ID, "after-approval", "One more concern", "en")
	if err != nil || !containsMemoryPrompt(provider.last, confirmed.Summary) {
		t.Fatal("confirmed memory missing from other session", err)
	}
	if err := s.deleteSession(ctx, 2, first.ID); err != nil {
		t.Fatal(err)
	}
	state, err = s.getMemory(ctx, 2)
	if err != nil || state.Summary != "" || state.Draft != "" {
		t.Fatalf("deleted source was retained: %+v %v", state, err)
	}
	if err := s.RevokeConsent(ctx, 2); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.sessionHistory(ctx, 2, second.ID, 0); !errors.Is(err, ErrConsentRequired) {
		t.Fatalf("history after revoke: %v", err)
	}
}

func containsMemoryPrompt(request GenerateRequest, value string) bool {
	for _, message := range request.Messages {
		if strings.Contains(message.Content, value) {
			return true
		}
	}
	return false
}
