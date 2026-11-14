package worker

import (
	"archive/zip"
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/srunal/srunal-go/internal/domain"
)

func presentationFixture(t *testing.T) []byte {
	t.Helper()
	var buffer bytes.Buffer
	archive := zip.NewWriter(&buffer)
	for name, text := range map[string]string{
		"[Content_Types].xml":  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
		"_rels/.rels":          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
		"ppt/presentation.xml": `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` + strings.Repeat(" ", 1500) + `</p:presentation>`,
	} {
		part, err := archive.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Store})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write([]byte(text)); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func TestResultValidation(t *testing.T) {
	document, err := BuildDocument(testOrder(domain.ProductEssay))
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, extension string
		data            []byte
		valid           bool
	}{
		{"word", ".docx", document, true},
		{"slides", ".pptx", presentationFixture(t), true},
		{"wrong format", ".pptx", document, false},
		{"fake magic", ".docx", append([]byte("PK"), make([]byte, 2000)...), false},
		{"truncated", ".docx", document[:len(document)/2], false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := validateResult(tc.data, tc.extension); (err == nil) != tc.valid {
				t.Fatalf("validateResult = %v, valid = %v", err, tc.valid)
			}
		})
	}
	dir := t.TempDir()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	file, err := root.Create("oversized.docx")
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Truncate(maxResultBytes + 1); err != nil {
		t.Fatal(err)
	}
	file.Close()
	if _, err := readResult(root, "oversized.docx"); err == nil {
		t.Fatal("oversized document accepted")
	}
	outside := filepath.Join(t.TempDir(), "private.docx")
	if err := os.WriteFile(outside, document, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(dir, "linked.docx")); err == nil {
		if _, err := readResult(root, "linked.docx"); err == nil {
			t.Fatal("symlink to another directory accepted")
		}
	}
}

func TestAgentRetryKeepsCompletedWorks(t *testing.T) {
	svc := testService(t)
	order := testOrder(domain.ProductEssay)
	order.Works = 3
	source, err := BuildDocument(order)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "document.docx")
	if err := os.WriteFile(path, source, 0o600); err != nil {
		t.Fatal(err)
	}
	names := agentResultNames(order)
	first := newAgentGenerator(svc, writeFakeAgentMulti(t, t.TempDir(), path, names[:2], 3))
	if _, _, err := first.GenerateAttempt(context.Background(), order, 1); err == nil {
		t.Fatal("failed first attempt accepted")
	}
	// The retry creates only work three. If works one and two are deleted,
	// validation fails rather than silently returning an incomplete delivery.
	retry := newAgentGenerator(svc, writeFakeAgentMulti(t, t.TempDir(), path, names[2:], 0))
	files, _, err := retry.GenerateAttempt(context.Background(), order, 2)
	if err != nil || len(files) != 3 {
		t.Fatalf("resume failed: files=%d, error=%v", len(files), err)
	}
	// A different job must never reuse outputs left by a previous generation.
	if _, _, err := retry.GenerateAttempt(context.Background(), order, 1); err == nil {
		t.Fatal("new job accepted stale outputs from the previous job")
	}
}

func TestOutputRulesMatchProductAndWorks(t *testing.T) {
	generator := newAgentGenerator(testService(t), "unused")
	for _, product := range []string{domain.ProductEssay, domain.ProductPresentation} {
		order := testOrder(product)
		order.Works = 3
		rules := string(generator.outputRules(order))
		for _, name := range agentResultNames(order) {
			if !strings.Contains(rules, name) {
				t.Fatalf("%s rules missing %s", product, name)
			}
		}
		if strings.Contains(rules, "{{") || strings.Contains(rules, "result.docx") {
			t.Fatalf("%s has conflicting output contract", product)
		}
		if product == domain.ProductPresentation && strings.Contains(rules, "Word (.docx)") {
			t.Fatal("presentation has Word instructions")
		}
	}
}
