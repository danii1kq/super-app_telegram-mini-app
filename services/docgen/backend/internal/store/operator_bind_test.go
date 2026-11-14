package store_test

import (
	"github.com/srunal/srunal-go/internal/auth"
	"github.com/srunal/srunal-go/internal/store"
	"testing"
)

func TestOperatorBindingChecksPasswordAndLocksFailures(t *testing.T) {
	s, ctx := testService(t)
	hash, err := auth.HashPassword("test-password-for-owner")
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Store.UpsertOperator(ctx, store.Operator{ID: "@owner", PasswordHash: hash, Active: true}); err != nil {
		t.Fatal(err)
	}
	for range 5 {
		if err = s.BindOperatorChat(ctx, "@owner", "incorrect", 7); err == nil {
			t.Fatal("wrong password accepted")
		}
	}
	if err = s.BindOperatorChat(ctx, "@owner", "test-password-for-owner", 7); err == nil {
		t.Fatal("locked chat accepted")
	}
	if _, err = s.Store.OperatorByChatID(ctx, 7); err == nil {
		t.Fatal("failed login gained operator role")
	}
	if err = s.BindOperatorChat(ctx, "@owner", "test-password-for-owner", 8); err != nil {
		t.Fatal(err)
	}
	op, err := s.Store.OperatorByChatID(ctx, 8)
	if err != nil || op.ID != "@owner" {
		t.Fatal(op, err)
	}
}
