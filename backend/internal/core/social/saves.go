package social

import (
	"context"
	"net/http"
	"strconv"
	"strings"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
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

type savedItem struct {
	ID     string `json:"id"`
	Author string `json:"author"`
	Title  string `json:"title"`
}

func (s *Service) savedItems(ctx context.Context, viewer int64, ids []int64) ([]savedItem, error) {
	rows, err := s.pool.Query(ctx, `SELECT p.id,u.public_name,coalesce(left(p.body_public,140),''),
	 p.body_sealed,p.key_id,p.author_id FROM social_post_saves sv
	 JOIN social_posts p ON p.id=sv.post_id JOIN users u ON u.id=p.author_id
	 WHERE sv.user_id=$1 AND p.id=ANY($2::bigint[]) AND u.status='active' AND `+visiblePostSQL, viewer, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]savedItem, 0, len(ids))
	for rows.Next() {
		var item savedItem
		var id, author int64
		var sealed []byte
		var keyID *string
		if err := rows.Scan(&id, &item.Author, &item.Title, &sealed, &keyID, &author); err != nil {
			return nil, err
		}
		if len(sealed) > 0 && keyID != nil {
			item.Title, err = s.content.OpenString(secure.Sealed{KeyID: *keyID, Ciphertext: sealed}, PostTextAAD(id, author))
			if err != nil {
				return nil, err
			}
		}
		item.ID = strconv.FormatInt(id, 10)
		title := []rune(strings.TrimSpace(item.Title))
		item.Title = string(title[:min(len(title), 140)])
		items = append(items, item)
	}
	return items, rows.Err()
}

func (h *Handler) savedItems(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	user, _ := auth.UserFrom(r.Context())
	ids, err := httpapi.SavedIDs(r.URL.Query().Get("ids"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	items, err := h.service.savedItems(r.Context(), user.ID, ids)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}
