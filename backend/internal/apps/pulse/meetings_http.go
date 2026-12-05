package pulse

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func meetingIDs(w http.ResponseWriter, r *http.Request) (viewerID, id int64, ok bool) {
	w.Header().Set("Cache-Control", "private, no-store")
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return 0, 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		httpapi.WriteError(w, httpapi.NotFound("Встреча не найдена"))
		return 0, 0, false
	}
	return user.ID, id, true
}

func (h *Handler) scheduleMeeting(w http.ResponseWriter, r *http.Request) {
	viewer, status, ok := meetingIDs(w, r)
	if !ok {
		return
	}
	var body MeetingPlan
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	result, err := h.service.ScheduleMeeting(r.Context(), viewer, status, body)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) viewMeeting(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := meetingIDs(w, r)
	if !ok {
		return
	}
	result, err := h.service.Meeting(r.Context(), viewer, id)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) setAttendance(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := meetingIDs(w, r)
	if !ok {
		return
	}
	var body struct {
		Attendance string `json:"attendance"`
		Revision   int    `json:"revision"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.SetAttendance(r.Context(), viewer, id, body.Attendance, body.Revision); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) rescheduleMeeting(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := meetingIDs(w, r)
	if !ok {
		return
	}
	var body MeetingChange
	if err := httpapi.DecodeJSON(w, r, &body, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.RescheduleMeeting(r.Context(), viewer, id, body); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) setCalendar(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := meetingIDs(w, r)
	if !ok {
		return
	}
	var body struct {
		Enabled *bool `json:"enabled"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if body.Enabled == nil {
		httpapi.WriteError(w, httpapi.BadRequest("meeting_invalid_calendar", "Укажите видимость в календаре"))
		return
	}
	if err := h.service.SetCalendar(r.Context(), viewer, id, *body.Enabled); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) cancelMeeting(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := meetingIDs(w, r)
	if !ok {
		return
	}
	if err := h.service.CancelMeeting(r.Context(), viewer, id); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
