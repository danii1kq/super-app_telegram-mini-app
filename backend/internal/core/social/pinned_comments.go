package social

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

func (s *Service) setPinnedComment(ctx context.Context, viewer, post, comment int64) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var id int64
		err := tx.QueryRow(ctx, `SELECT p.id FROM social_posts p WHERE p.id=$2 AND p.author_id=$1 AND `+visiblePostSQL+
			` FOR UPDATE OF p`, viewer, post).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Публикация не найдена")
		}
		if err != nil {
			return err
		}
		if comment != 0 {
			err = tx.QueryRow(ctx, `SELECT c.id FROM social_comments c WHERE c.post_id=$2 AND c.id=$3
				AND c.reply_to_id IS NULL AND `+visibleCommentSQL+` FOR UPDATE OF c`, viewer, post, comment).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return httpapi.NotFound("Комментарий не найден")
			}
			if err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE social_comments SET pinned=false WHERE post_id=$1 AND pinned AND id<>$2`, post, comment); err != nil {
			return err
		}
		if comment == 0 {
			return nil
		}
		_, err = tx.Exec(ctx, `UPDATE social_comments SET pinned=true WHERE post_id=$1 AND id=$2 AND NOT pinned`, post, comment)
		return err
	})
}

func (s *Service) pinnedComment(ctx context.Context, viewer, post int64) (*commentQuoteDTO, error) {
	var id, author int64
	var name string
	var text commentText
	err := s.pool.QueryRow(ctx, `SELECT c.id,c.author_id,u.public_name,coalesce(c.body_public,''),c.body_sealed,c.key_id
		FROM social_posts p JOIN social_comments c ON c.post_id=p.id JOIN users u ON u.id=c.author_id
		WHERE p.id=$2 AND c.pinned AND c.reply_to_id IS NULL AND `+visiblePostSQL+` AND `+visibleCommentSQL, viewer, post).
		Scan(&id, &author, &name, &text.public, &text.sealed, &text.keyID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	body, err := s.openComment(id, author, text)
	if err != nil {
		return nil, err
	}
	preview := []rune(strings.TrimSpace(body))
	if len(preview) > 160 {
		preview = append(preview[:160], '…')
	}
	return &commentQuoteDTO{ID: itoa(id), AuthorName: name, Body: string(preview)}, nil
}

func (h *Handler) setPinnedComment(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	post, err := postRequestID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var comment int64
	if r.Method == http.MethodPut {
		var input struct {
			ID int64 `json:"comment_id,string"`
		}
		if err := httpapi.DecodeJSON(w, r, &input, 1024); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		if input.ID <= 0 {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID комментария"))
			return
		}
		comment = input.ID
	}
	if err := h.service.setPinnedComment(r.Context(), user.ID, post, comment); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
