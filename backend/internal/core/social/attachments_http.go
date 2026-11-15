package social

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

type attachmentDTO struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Mime   string `json:"mime"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Size   int64  `json:"size"`
}

func toAttachmentDTO(attachment Attachment) attachmentDTO {
	return attachmentDTO{
		ID: strconv.FormatInt(attachment.ID, 10), Kind: attachment.Kind, Mime: attachment.Mime,
		Width: attachment.Width, Height: attachment.Height, Size: attachment.Size,
	}
}

func (h *Handler) uploadPostAttachment(w http.ResponseWriter, r *http.Request) {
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
	content, err := readAttachmentBody(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	attachment, err := h.service.AddAttachment(r.Context(), user.ID, postID, 0, content)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, toAttachmentDTO(attachment))
}

func (h *Handler) uploadCommentAttachment(w http.ResponseWriter, r *http.Request) {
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
	content, err := readAttachmentBody(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	attachment, err := h.service.AddAttachment(r.Context(), user.ID, 0, commentID, content)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, toAttachmentDTO(attachment))
}

// downloadAttachment serves the bytes to a viewer allowed to read the post.
func (h *Handler) downloadAttachment(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	attachmentID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || attachmentID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	attachment, content, err := h.service.OpenAttachment(r.Context(), user.ID, attachmentID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	// The type was decided by decoding the bytes, so it is safe to render.
	w.Header().Set("Content-Type", attachment.Mime)
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(content)
}
