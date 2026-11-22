package httpapi

import (
	"encoding/hex"
	"errors"
	"io"
	"mime"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"
)

type CommentForm struct {
	Body    string
	ReplyTo string
	Image   []byte
}

func IsMultipart(r *http.Request) bool {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	return kind == "multipart/form-data"
}

// RequestKey is optional for old JSON clients and required for atomic uploads.
func RequestKey(r *http.Request, required bool) (string, error) {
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
	fields, image, err := ReadImageForm(w, r, maxFile, BadRequest("invalid_comment_form", "Проверьте текст и файл комментария"), "body", "reply_to_id")
	return CommentForm{Body: fields["body"], ReplyTo: fields["reply_to_id"], Image: image}, err
}

// ReadImageForm reads one bounded image and the permitted text fields without a temporary file.
func ReadImageForm(w http.ResponseWriter, r *http.Request, maxFile int64, invalid error, textFields ...string) (map[string]string, []byte, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxFile+(64<<10))
	read, err := r.MultipartReader()
	if err != nil {
		return nil, nil, invalid
	}
	fields := make(map[string]string, len(textFields))
	var image []byte
	for {
		part, err := read.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, nil, invalid
		}
		name := part.FormName()
		if name == "image" {
			if image != nil {
				return nil, nil, invalid
			}
			image, err = io.ReadAll(io.LimitReader(part, maxFile+1))
			if err != nil || len(image) == 0 || int64(len(image)) > maxFile {
				return nil, nil, invalid
			}
			continue
		}
		if _, duplicate := fields[name]; duplicate || !slices.Contains(textFields, name) {
			return nil, nil, invalid
		}
		const maxText = 16 << 10
		data, err := io.ReadAll(io.LimitReader(part, maxText+1))
		if err != nil || len(data) > maxText || !utf8.Valid(data) {
			return nil, nil, invalid
		}
		fields[name] = string(data)
	}
	if len(image) == 0 {
		return nil, nil, invalid
	}
	return fields, image, nil
}
