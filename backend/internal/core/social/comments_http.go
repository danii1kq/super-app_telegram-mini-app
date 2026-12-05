package social

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
)

type commentDTO struct {
	ID         string           `json:"id"`
	PostID     string           `json:"post_id"`
	AuthorID   string           `json:"author_id"`
	AuthorName string           `json:"author_name"`
	Body       string           `json:"body"`
	CreatedAt  string           `json:"created_at"`
	ReplyTo    *commentQuoteDTO `json:"reply_to,omitempty"`
	ParentID   *string          `json:"reply_to_id,omitempty"`
	Attachment *attachmentDTO   `json:"attachment,omitempty"`
	ReplyCount *int64           `json:"reply_count,omitempty"`
}

type commentQuoteDTO struct {
	ID         string `json:"id"`
	AuthorName string `json:"author_name"`
	Body       string `json:"body"`
}

func commentToDTO(comment Comment) commentDTO {
	out := commentDTO{ID: itoa(comment.ID), PostID: itoa(comment.PostID), AuthorID: itoa(comment.AuthorID),
		AuthorName: comment.AuthorName, Body: comment.Body, CreatedAt: comment.CreatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		ReplyCount: comment.ReplyCount}
	if quote := comment.ReplyTo; quote != nil {
		out.ReplyTo = &commentQuoteDTO{ID: itoa(quote.ID), AuthorName: quote.AuthorName, Body: quote.Body}
	}
	if comment.ParentID != nil {
		parent := itoa(*comment.ParentID)
		out.ParentID = &parent
	}
	if comment.Attachment != nil {
		attachment := toAttachmentDTO(*comment.Attachment)
		out.Attachment = &attachment
	}
	return out
}

func (h *Handler) comments(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	postID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || postID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if r.URL.Query().Get("view") == "focus" {
		target, err := httpapi.CommentFocus(r.URL.Query())
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		comments, err := h.service.commentPage(r.Context(), user.ID, postID, 0, &target, "focus")
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		items := make([]commentDTO, 0, len(comments))
		for _, comment := range comments {
			items = append(items, commentToDTO(comment))
		}
		httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
		return
	}
	if r.URL.Query().Get("view") == "branch" {
		parent, after, err := httpapi.BranchCursor(r.URL.Query())
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		comments, err := h.service.commentPage(r.Context(), user.ID, postID, after, &parent, "branch")
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		var next *string
		if len(comments) > httpapi.BranchPageSize {
			comments = comments[:httpapi.BranchPageSize]
			value := itoa(comments[len(comments)-1].ID)
			next = &value
		}
		items := make([]commentDTO, 0, len(comments))
		for _, comment := range comments {
			items = append(items, commentToDTO(comment))
		}
		httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next_after": next})
		return
	}
	before, err := cursorID(r.URL.Query().Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	thread, err := httpapi.ThreadParent(r.URL.Query())
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	comments, err := h.service.comments(r.Context(), user.ID, postID, before, thread)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if len(comments) > 20 {
		comments = comments[:20]
		value := itoa(comments[19].ID)
		next = &value
	}
	out := make([]commentDTO, 0, len(comments))
	for _, comment := range comments {
		out = append(out, commentToDTO(comment))
	}
	result := map[string]any{"comments": out, "next_before": next}
	if before == 0 && (thread == nil || *thread == 0) {
		pinned, err := h.service.pinnedComment(r.Context(), user.ID, postID)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		if pinned != nil {
			result["pinned_comment"] = pinned
		}
	}
	httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) createComment(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	postID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || postID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body struct {
		Body      string `json:"body"`
		ReplyToID string `json:"reply_to_id"`
	}
	multipart := httpapi.IsMultipart(r)
	key, err := httpapi.RequestKey(r, multipart)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	input := NewComment{requestKey: key}
	if multipart {
		release, ok := media.TryAcquireUpload()
		if !ok {
			w.Header().Set("Retry-After", "5")
			httpapi.WriteError(w, &httpapi.Error{Status: http.StatusTooManyRequests, Code: "image_busy", Message: "Попробуйте загрузить ещё раз через несколько секунд"})
			return
		}
		defer release()
		form, err := httpapi.ReadCommentForm(w, r, maxAttachmentBytes)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		body.Body, body.ReplyToID, input.image = form.Body, form.ReplyTo, form.Image
	} else if err := httpapi.DecodeJSON(w, r, &body, 16<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	input.Body = body.Body
	if body.ReplyToID != "" {
		input.ReplyToID, err = strconv.ParseInt(body.ReplyToID, 10, 64)
		if err != nil || input.ReplyToID <= 0 {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_reply_to_id", "Некорректный ID комментария"))
			return
		}
	}
	comment, err := h.service.CreateComment(r.Context(), user.ID, postID, input)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, commentToDTO(comment))
}

func (h *Handler) deleteComment(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	commentID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || commentID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.DeleteComment(r.Context(), user.ID, commentID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func cursorID(raw string) (int64, error) {
	if raw == "" {
		return 0, nil
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || value <= 0 {
		return 0, httpapi.BadRequest("invalid_cursor", "Некорректный курсор")
	}
	return value, nil
}
