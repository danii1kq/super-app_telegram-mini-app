package social

import (
	"context"
	"errors"
	"net/http"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

type discussionEntry struct {
	PostID  int64  `json:"post_id,string"`
	Author  string `json:"author"`
	Excerpt string `json:"excerpt"`
	First   int64  `json:"first_unread_id,string,omitempty"`
}

func (s *Service) listDiscussions(ctx context.Context, viewer, before int64, unread bool) ([]discussionEntry, error) {
	rows, err := s.pool.Query(ctx, `SELECT p.id,u.public_name,left(coalesce(p.body_public,''),100),coalesce(first.id,0)
	  FROM social_post_watches w JOIN social_posts p ON p.id=w.post_id JOIN users u ON u.id=p.author_id
	  LEFT JOIN LATERAL (
	    SELECT c.id FROM social_comments c
	    WHERE c.post_id=p.id AND c.id>w.last_read_id AND c.author_id<>$1 AND `+visibleCommentSQL+`
	    ORDER BY c.id LIMIT 1
	  ) first ON true
	  WHERE w.user_id=$1 AND ($2::bigint=0 OR w.post_id<$2)
	    AND (NOT $3 OR first.id IS NOT NULL) AND `+visiblePostSQL+`
	  ORDER BY w.post_id DESC LIMIT 21`, viewer, before, unread)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]discussionEntry, 0, 21)
	for rows.Next() {
		var item discussionEntry
		if err := rows.Scan(&item.PostID, &item.Author, &item.Excerpt, &item.First); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func (s *Service) beginWatch(ctx context.Context, viewer, post int64) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var found int64
		err := tx.QueryRow(ctx, `SELECT p.id FROM social_posts p WHERE p.id=$2 AND `+visiblePostSQL+` FOR UPDATE OF p`,
			viewer, post).Scan(&found)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Публикация не найдена")
		}
		if err != nil {
			return err
		}
		// The post lock also serializes comment creation and ID assignment.
		_, err = tx.Exec(ctx, `INSERT INTO social_post_watches (user_id,post_id,last_read_id)
		  SELECT $1,$2,coalesce(max(id),0) FROM social_comments WHERE post_id=$2 ON CONFLICT DO NOTHING`, viewer, post)
		return err
	})
}

func (s *Service) markDiscussion(ctx context.Context, viewer, post, comment int64) error {
	tag, err := s.pool.Exec(ctx, `UPDATE social_post_watches w SET last_read_id=greatest(w.last_read_id,c.id)
	  FROM social_comments c JOIN social_posts p ON p.id=c.post_id
	  WHERE w.user_id=$1 AND w.post_id=$2 AND p.id=w.post_id AND c.id=$3 AND `+visiblePostSQL+` AND `+visibleCommentSQL,
		viewer, post, comment)
	if err == nil && tag.RowsAffected() == 0 {
		return httpapi.NotFound("Обсуждение не найдено")
	}
	return err
}

func postRequestID(r *http.Request) (int64, error) {
	id, err := cursorID(r.PathValue("id"))
	if err == nil && id == 0 {
		err = httpapi.BadRequest("invalid_id", "Некорректный ID")
	}
	return id, err
}

func (h *Handler) discussionWatch(w http.ResponseWriter, r *http.Request) {
	viewer, _ := auth.UserFrom(r.Context())
	post, err := postRequestID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	ctx := r.Context()
	watching := r.Method == http.MethodPut
	switch r.Method {
	case http.MethodGet:
		err = h.service.pool.QueryRow(ctx, `SELECT EXISTS (
		  SELECT 1 FROM social_post_watches w WHERE w.user_id=$1 AND w.post_id=p.id
		) FROM social_posts p WHERE p.id=$2 AND `+visiblePostSQL, viewer.ID, post).Scan(&watching)
		if errors.Is(err, pgx.ErrNoRows) {
			err = httpapi.NotFound("Публикация не найдена")
		}
	case http.MethodPut:
		err = h.service.beginWatch(ctx, viewer.ID, post)
	case http.MethodDelete:
		_, err = h.service.pool.Exec(ctx, `DELETE FROM social_post_watches WHERE user_id=$1 AND post_id=$2`, viewer.ID, post)
	}
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"watching": watching})
}

func (h *Handler) readDiscussion(w http.ResponseWriter, r *http.Request) {
	viewer, _ := auth.UserFrom(r.Context())
	post, err := postRequestID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var input struct {
		Comment int64 `json:"comment_id,string"`
	}
	if err := httpapi.DecodeJSON(w, r, &input, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if input.Comment <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID комментария"))
		return
	}
	if err := h.service.markDiscussion(r.Context(), viewer.ID, post, input.Comment); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) discussions(w http.ResponseWriter, r *http.Request) {
	viewer, _ := auth.UserFrom(r.Context())
	params := r.URL.Query()
	before, err := cursorID(params.Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	items, err := h.service.listDiscussions(r.Context(), viewer.ID, before, params.Get("unread") == "1")
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if len(items) > 20 {
		items = items[:20]
		value := itoa(items[19].PostID)
		next = &value
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next_before": next})
}
