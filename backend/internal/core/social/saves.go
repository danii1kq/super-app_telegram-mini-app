package social

import (
	"context"
	"net/http"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func (s *Service) savePost(ctx context.Context, viewer, id int64) error {
	var allowed bool
	err := s.pool.QueryRow(ctx, `WITH visible AS (
	 SELECT p.id FROM social_posts p WHERE p.id=$2 AND `+visiblePostSQL+`
	), saved AS (
	 INSERT INTO social_post_saves(user_id, post_id) SELECT $1,id FROM visible
	 ON CONFLICT (user_id, post_id) DO NOTHING
	) SELECT EXISTS (SELECT 1 FROM visible)`, viewer, id).Scan(&allowed)
	if err == nil && !allowed {
		return httpapi.NotFound("Публикация не найдена")
	}
	return err
}

func (h *Handler) savePost(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := cursorID(r.PathValue("id"))
	if err != nil || id == 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if r.Method == http.MethodDelete {
		_, err = h.service.pool.Exec(r.Context(), `DELETE FROM social_post_saves WHERE user_id=$1 AND post_id=$2`, user.ID, id)
	} else {
		err = h.service.savePost(r.Context(), user.ID, id)
	}
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
