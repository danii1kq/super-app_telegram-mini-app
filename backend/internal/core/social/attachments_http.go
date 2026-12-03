package social

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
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
	h.uploadAttachment(w, r, false)
}

func (h *Handler) uploadCommentAttachment(w http.ResponseWriter, r *http.Request) {
	h.uploadAttachment(w, r, true)
}

func (h *Handler) uploadAttachment(w http.ResponseWriter, r *http.Request, isComment bool) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || targetID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	release, ok := media.TryAcquireUpload()
	if !ok {
		w.Header().Set("Retry-After", "5")
		httpapi.WriteError(w, &httpapi.Error{Status: http.StatusTooManyRequests, Code: "image_busy", Message: "Попробуйте загрузить ещё раз через несколько секунд"})
		return
	}
	defer release()

	content, err := readAttachmentBody(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	postID, commentID := targetID, int64(0)
	if isComment {
		postID, commentID = 0, targetID
	}
	attachment, err := h.service.AddAttachment(r.Context(), user.ID, postID, commentID, content)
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
	if r.Method == http.MethodHead {
		if err := h.service.checkAttachmentAccess(r.Context(), user.ID, attachmentID); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	attachment, content, err := h.service.OpenAttachment(r.Context(), user.ID, attachmentID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	// The type was decided by decoding the bytes, so it is safe to render.
	w.Header().Set("Content-Type", attachment.Mime)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(content)
}
