package social

import (
	"errors"
	"net/http"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

func (h *Handler) post(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := cursorID(r.PathValue("id"))
	if err != nil || id == 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	post, err := h.service.byID(r.Context(), id, user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	dto := toDTO(post)
	// The single post carries its photo too: the feed and the profile already do,
	// and a post that loses its picture when opened reads as a broken screen.
	if attachments, err := h.service.attachmentsFor(r.Context(), []int64{post.ID}); err == nil {
		if attachment, ok := attachments[post.ID]; ok {
			value := toAttachmentDTO(attachment)
			dto.Attachment = &value
		}
	}
	httpapi.WriteJSON(w, http.StatusOK, dto)
}

func (h *Handler) view(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := cursorID(r.PathValue("id"))
	if err != nil || id == 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	count, err := h.service.RecordView(r.Context(), user.ID, id)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]int{"views": count})
}

func (h *Handler) authorPosts(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := cursorID(r.PathValue("id"))
	if err != nil || id == 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	before, err := cursorID(r.URL.Query().Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	posts, err := h.service.AuthorPosts(r.Context(), user.ID, id, before, 21)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if len(posts) > 20 {
		posts = posts[:20]
		value := itoa(posts[19].ID)
		next = &value
	}
	out := make([]postDTO, 0, len(posts))
	// One query for the whole page: a profile grid needs the same previews the
	// feed shows, and a per-post query would be an N+1.
	attachments, err := h.service.attachmentsFor(r.Context(), postIDs(posts))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	for _, post := range posts {
		dto := toDTO(post)
		if attachment, ok := attachments[post.ID]; ok {
			value := toAttachmentDTO(attachment)
			dto.Attachment = &value
		}
		out = append(out, dto)
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"posts": out, "next_before": next})
}

func (h *Handler) sharePost(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := cursorID(r.PathValue("id"))
	if err != nil || id == 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var shares int64
	err = h.service.pool.QueryRow(r.Context(), `UPDATE social_posts p SET shares=p.shares+1
	 WHERE p.id=$2 AND `+visiblePostSQL+` RETURNING p.shares`, user.ID, id).Scan(&shares)
	if errors.Is(err, pgx.ErrNoRows) {
		err = httpapi.NotFound("Публикация не найдена")
	}
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]int64{"shares": shares})
}
