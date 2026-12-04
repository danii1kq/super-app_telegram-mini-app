package social

import (
	"context"
	"net/http"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func feedCursor(raw string) (int64, error) {
	if raw == "0" {
		return 0, nil
	}
	if raw == "" {
		return 0, httpapi.BadRequest("invalid_cursor", "Укажите курсор")
	}
	return cursorID(raw)
}

func (s *Service) countNewPosts(ctx context.Context, viewer, after int64, mode string) (int, error) {
	var count int
	err := s.pool.QueryRow(ctx, `SELECT count(*) FROM (
	  SELECT 1 FROM social_posts p WHERE p.id > $2 AND `+visiblePostSQL+`
	    AND ($3 <> 'friends' OR `+friendsFeedSQL+`)
	  ORDER BY p.id DESC LIMIT 101
	) fresh`, viewer, after, mode).Scan(&count)
	return count, err
}

func (h *Handler) feedNew(w http.ResponseWriter, r *http.Request) {
	viewer, _ := auth.UserFrom(r.Context())
	params := r.URL.Query()
	after, err := feedCursor(params.Get("after"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	mode := params.Get("mode")
	if mode != "" && mode != "friends" {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_feed_mode", "Некорректный режим ленты"))
		return
	}
	count, err := h.service.countNewPosts(r.Context(), viewer.ID, after, mode)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]int{"count": count})
}
