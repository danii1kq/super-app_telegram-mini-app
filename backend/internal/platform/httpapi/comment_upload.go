package httpapi

import (
	"encoding/hex"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
	"unicode/utf8"
)

type CommentForm struct {
	Body    string
	ReplyTo string
	Image   []byte
}

func IsCommentUpload(r *http.Request) bool {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	return kind == "multipart/form-data"
}

// CommentKey is optional for old JSON clients and required for atomic uploads.
func CommentKey(r *http.Request, required bool) (string, error) {
	key := r.Header.Get("Idempotency-Key")
	if key == "" && !required {
		return "", nil
	}
	if len(key) == 36 && key[8] == '-' && key[13] == '-' && key[18] == '-' && key[23] == '-' {
		if bytes, err := hex.DecodeString(strings.ReplaceAll(key, "-", "")); err == nil && len(bytes) == 16 {
			return strings.ToLower(key), nil
		}
	}
	return "", BadRequest("invalid_request_key", "Некорректный ключ отправки")
}

func ReadCommentForm(w http.ResponseWriter, r *http.Request, maxFile int64) (CommentForm, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxFile+(64<<10))
	read, err := r.MultipartReader()
	invalid := BadRequest("invalid_comment_form", "Проверьте текст и файл комментария")
	if err != nil {
		return CommentForm{}, invalid
	}
	var input CommentForm
	seen := make(map[string]bool, 3)
	for {
		part, err := read.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return CommentForm{}, invalid
		}
		name := part.FormName()
		if seen[name] || (name != "body" && name != "reply_to_id" && name != "image") {
			return CommentForm{}, invalid
		}
		seen[name] = true
		limit := int64(16 << 10)
		if name == "image" {
			limit = maxFile
		}
		data, err := io.ReadAll(io.LimitReader(part, limit+1))
		if err != nil || int64(len(data)) > limit || (name != "image" && !utf8.Valid(data)) {
			return CommentForm{}, invalid
		}
		switch name {
		case "body":
			input.Body = string(data)
		case "reply_to_id":
			input.ReplyTo = string(data)
		case "image":
			input.Image = data
		}
	}
	if len(input.Image) == 0 {
		return CommentForm{}, invalid
	}
	return input, nil
}
