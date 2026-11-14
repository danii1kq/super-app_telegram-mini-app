package worker

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const (
	maxResultBytes         = 50 << 20
	maxOrderResultBytes    = 100 << 20
	maxExpandedResultBytes = 200 << 20
)

// Agent output is untrusted. Root prevents symlinks escaping the work directory,
// and the limits apply before allocating or decompressing a document.
func readResult(root *os.Root, name string) ([]byte, error) {
	info, err := root.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() < 1024 || info.Size() > maxResultBytes {
		return nil, fmt.Errorf("worker: %s must be a regular OOXML document of 1 KiB to 50 MiB", name)
	}
	file, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	content, err := io.ReadAll(io.LimitReader(file, maxResultBytes+1))
	if err != nil {
		return nil, err
	}
	if len(content) > maxResultBytes {
		return nil, fmt.Errorf("worker: %s exceeds 50 MiB", name)
	}
	if err := validateResult(content, filepath.Ext(name)); err != nil {
		return nil, fmt.Errorf("worker: %s: %w", name, err)
	}
	return content, nil
}

func validateResult(content []byte, extension string) error {
	archive, err := zip.NewReader(bytes.NewReader(content), int64(len(content)))
	if err != nil {
		return fmt.Errorf("invalid OOXML ZIP: %w", err)
	}
	mainPart := "word/document.xml"
	if extension == ".pptx" {
		mainPart = "ppt/presentation.xml"
	}
	required := map[string]bool{"[Content_Types].xml": false, "_rels/.rels": false, mainPart: false}
	if len(archive.File) > 2000 {
		return fmt.Errorf("too many OOXML entries")
	}
	var expanded uint64
	for _, part := range archive.File {
		if part.UncompressedSize64 > maxExpandedResultBytes-expanded {
			return fmt.Errorf("expanded OOXML exceeds 200 MiB")
		}
		expanded += part.UncompressedSize64
		lower := strings.ToLower(part.Name)
		if strings.Contains(lower, "vbaproject") || strings.Contains(lower, "activex/") {
			return fmt.Errorf("active OOXML content is not allowed")
		}
		if _, ok := required[part.Name]; ok {
			required[part.Name] = part.UncompressedSize64 > 0
		}
		reader, err := part.Open()
		if err != nil {
			return err
		}
		// Reading through EOF verifies CRC and rejects corrupt/truncated ZIPs.
		_, readErr := io.Copy(io.Discard, io.LimitReader(reader, int64(part.UncompressedSize64)+1))
		closeErr := reader.Close()
		if readErr != nil {
			return readErr
		}
		if closeErr != nil {
			return closeErr
		}
	}
	for part, found := range required {
		if !found {
			return fmt.Errorf("missing OOXML part %s", part)
		}
	}
	return nil
}
