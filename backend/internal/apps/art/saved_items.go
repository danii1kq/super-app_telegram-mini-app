package art

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func (h *Handler) savedItems(w http.ResponseWriter, r *http.Request, viewer int64) (any, error) {
	w.Header().Set("Cache-Control", "private, no-store")
	ids, err := httpapi.SavedIDs(r.URL.Query().Get("ids"))
	if err != nil {
		return nil, err
	}
	rows, err := h.service.pool.Query(r.Context(), `SELECT p.id,coalesce(nullif(a.settings->>'name',''),u.public_name),
	 CASE WHEN p.nsfw THEN '' ELSE left(coalesce(nullif(p.title,''),p.caption),140) END,p.nsfw
	 FROM art_saves sv JOIN art_posts p ON p.id=sv.post_id JOIN users u ON u.id=p.author_id
	 LEFT JOIN art_profiles a ON a.user_id=u.id
	 WHERE sv.user_id=$1 AND p.id=ANY($2::bigint[]) AND `+VisiblePostSQL, viewer, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type item struct {
		ID        string `json:"id"`
		Author    string `json:"author"`
		Title     string `json:"title"`
		Sensitive bool   `json:"sensitive"`
	}
	items := make([]item, 0, len(ids))
	for rows.Next() {
		var post item
		var id int64
		if err := rows.Scan(&id, &post.Author, &post.Title, &post.Sensitive); err != nil {
			return nil, err
		}
		post.ID = strconv.FormatInt(id, 10)
		items = append(items, post)
	}
	return map[string]any{"items": items}, rows.Err()
}
