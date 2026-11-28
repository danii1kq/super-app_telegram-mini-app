package pulse

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func timeVoteIDs(w http.ResponseWriter, r *http.Request) (int64, int64, bool) {
	w.Header().Set("Cache-Control", "private, no-store")
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return 0, 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return 0, 0, false
	}
	return user.ID, id, true
}

func (h *Handler) replaceTimeVotes(w http.ResponseWriter, r *http.Request) {
	viewerID, statusID, ok := timeVoteIDs(w, r)
	if !ok {
		return
	}
	var body struct {
		SlotIDs []string `json:"slot_ids"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	ids := make([]int64, 0, len(body.SlotIDs))
	for _, raw := range body.SlotIDs {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id <= 0 {
			httpapi.WriteError(w, httpapi.Validation(map[string]string{"slot_ids": "Некорректный вариант"}, "Проверьте выбранные времена"))
			return
		}
		ids = append(ids, id)
	}
	if err := h.service.ReplaceTimeVotes(r.Context(), viewerID, statusID, ids); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) selectFinalSlot(w http.ResponseWriter, r *http.Request) {
	authorID, statusID, ok := timeVoteIDs(w, r)
	if !ok {
		return
	}
	var body struct {
		SlotID string `json:"slot_id"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	slotID, err := strconv.ParseInt(body.SlotID, 10, 64)
	if err != nil || slotID <= 0 {
		httpapi.WriteError(w, httpapi.Validation(map[string]string{"slot_id": "Некорректный вариант"}, "Выберите время встречи"))
		return
	}
	meeting, err := h.service.SelectFinalSlot(r.Context(), authorID, statusID, slotID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, meeting)
}
