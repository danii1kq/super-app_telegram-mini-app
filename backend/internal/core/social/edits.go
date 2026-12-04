package social

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

func validatePostBody(body string, hasAttachment bool) error {
	if body == "" && !hasAttachment {
		return httpapi.Validation(map[string]string{"body": "Текст не может быть пустым"}, "Проверьте поля")
	}
	if utf8.RuneCountInString(body) > 4000 {
		return httpapi.Validation(map[string]string{"body": "Слишком длинный текст"}, "Проверьте поля")
	}
	if strings.ContainsRune(body, 0) {
		return httpapi.Validation(map[string]string{"body": "Недопустимый текст публикации"}, "Проверьте поля")
	}
	return nil
}

func editTimestamp(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }

func (s *Service) updatePostBody(ctx context.Context, authorID, id int64, body string, expected *time.Time) (time.Time, error) {
	var editedAt time.Time
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var audience string
		var previous *time.Time
		var hasContent, muted bool
		err := tx.QueryRow(ctx, `SELECT p.audience, p.edited_at,
		 (EXISTS (SELECT 1 FROM social_attachments a WHERE a.post_id=p.id) OR EXISTS (SELECT 1 FROM social_post_polls poll WHERE poll.post_id=p.id)),
		 EXISTS (SELECT 1 FROM user_restrictions r WHERE r.user_id=$1 AND r.kind='mute'
		         AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at > now()))
		 FROM social_posts p WHERE p.id=$2 AND p.author_id=$1 AND `+visiblePostSQL+` FOR UPDATE OF p`, authorID, id).
			Scan(&audience, &previous, &hasContent, &muted)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Публикация не найдена")
		}
		if err != nil {
			return err
		}
		if muted {
			return httpapi.Forbidden("Вам запрещено писать")
		}
		if (previous == nil) != (expected == nil) || previous != nil && !previous.Equal(*expected) {
			return httpapi.Conflict("post_changed", "Публикация уже изменена")
		}
		if err := validatePostBody(body, hasContent); err != nil {
			return err
		}
		var public, keyID *string
		var sealed []byte
		if audience == "public" {
			public = &body
		} else {
			value, err := s.content.SealString(body, PostTextAAD(id, authorID))
			if err != nil {
				return err
			}
			sealed, keyID = value.Ciphertext, &value.KeyID
		}
		return tx.QueryRow(ctx, `UPDATE social_posts
		 SET body_public=$2, body_sealed=$3, key_id=$4,
		     edited_at=GREATEST(clock_timestamp(), edited_at + interval '1 microsecond')
		 WHERE id=$1 RETURNING edited_at`, id, public, sealed, keyID).Scan(&editedAt)
	})
	return editedAt, err
}

func (h *Handler) editPost(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := cursorID(r.PathValue("id"))
	if err != nil || id == 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var input struct {
		Body     *string `json:"body"`
		EditedAt *string `json:"edited_at"`
	}
	if err := httpapi.DecodeJSON(w, r, &input, 64<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if input.Body == nil || input.EditedAt == nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_edit", "Передайте текст и версию публикации"))
		return
	}
	var expected *time.Time
	if *input.EditedAt != "" {
		value, err := time.Parse(time.RFC3339Nano, *input.EditedAt)
		if err != nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_edit", "Некорректная версия публикации"))
			return
		}
		expected = &value
	}
	body := strings.TrimSpace(*input.Body)
	editedAt, err := h.service.updatePostBody(r.Context(), user.ID, id, body, expected)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]string{"body": body, "edited_at": editTimestamp(editedAt)})
}
