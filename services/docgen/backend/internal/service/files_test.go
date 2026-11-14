package service

import (
	"log/slog"
	"os"
	"testing"
	"time"

	"github.com/srunal/srunal-go/internal/config"
)

func TestResultVersionsHaveIndependentStorage(t *testing.T) {
	svc := New(nil, &config.Config{StorageDir: t.TempDir(), ResultTTL: time.Hour}, slog.Default())
	if err := svc.EnsureStorage(); err != nil {
		t.Fatal(err)
	}
	first, err := svc.WriteResultFile("DG-260391", "resultat_DG_260391.docx", docxMimeType, []byte("original"))
	if err != nil {
		t.Fatal(err)
	}
	second, err := svc.WriteResultFile("DG-260391", first.FileName, docxMimeType, []byte("revision"))
	if err != nil {
		t.Fatal(err)
	}
	if first.StorageKey == second.StorageKey {
		t.Fatal("revision overwrote the original storage key")
	}
	for _, item := range []struct{ path, want string }{
		{svc.ResultFilePath(first), "original"}, {svc.ResultFilePath(second), "revision"},
	} {
		content, err := os.ReadFile(item.path)
		if err != nil || string(content) != item.want {
			t.Fatalf("read version: %q, %v", content, err)
		}
	}
	if err := os.Remove(svc.ResultFilePath(first)); err != nil {
		t.Fatal(err)
	}
	if content, err := os.ReadFile(svc.ResultFilePath(second)); err != nil || string(content) != "revision" {
		t.Fatalf("expiring the original removed the revision: %q, %v", content, err)
	}
}
