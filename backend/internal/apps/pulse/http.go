package pulse

import (
	"net/http"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

type Handler struct {
	service *Service
	auth    *auth.Service
}

func NewHandler(service *Service, authService *auth.Service) *Handler {
	return &Handler{service: service, auth: authService}
}

func (h *Handler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/pulse", h.auth.Middleware(http.HandlerFunc(h.feed)))
	mux.Handle("GET /api/v1/pulse/{id}", h.auth.Middleware(http.HandlerFunc(h.viewStatus)))
	mux.Handle("POST /api/v1/pulse", h.auth.Middleware(http.HandlerFunc(h.create)))
	mux.Handle("POST /api/v1/pulse/{id}/responses", h.auth.Middleware(http.HandlerFunc(h.respond)))
	mux.Handle("GET /api/v1/pulse/{id}/responses", h.auth.Middleware(http.HandlerFunc(h.responders)))
	mux.Handle("DELETE /api/v1/pulse/{id}/responses", h.auth.Middleware(http.HandlerFunc(h.cancelResponse)))
	mux.Handle("POST /api/v1/pulse/{id}/close", h.auth.Middleware(http.HandlerFunc(h.close)))
	mux.Handle("POST /api/v1/pulse/{id}/meeting", h.auth.Middleware(http.HandlerFunc(h.scheduleMeeting)))
	mux.Handle("PUT /api/v1/pulse/{id}/time-votes", h.auth.Middleware(http.HandlerFunc(h.replaceTimeVotes)))
	mux.Handle("POST /api/v1/pulse/{id}/final-slot", h.auth.Middleware(http.HandlerFunc(h.selectFinalSlot)))
	mux.Handle("GET /api/v1/pulse-meetings/{id}", h.auth.Middleware(http.HandlerFunc(h.viewMeeting)))
	mux.Handle("PATCH /api/v1/pulse-meetings/{id}", h.auth.Middleware(http.HandlerFunc(h.rescheduleMeeting)))
	mux.Handle("PUT /api/v1/pulse-meetings/{id}/attendance", h.auth.Middleware(http.HandlerFunc(h.setAttendance)))
	mux.Handle("PUT /api/v1/pulse-meetings/{id}/calendar", h.auth.Middleware(http.HandlerFunc(h.setCalendar)))
	mux.Handle("DELETE /api/v1/pulse-meetings/{id}", h.auth.Middleware(http.HandlerFunc(h.cancelMeeting)))
}

func (h *Handler) viewStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	user, _ := auth.UserFrom(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		httpapi.WriteError(w, httpapi.NotFound("Статус не найден"))
		return
	}
	status, err := h.service.ViewStatus(r.Context(), user.ID, id)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, statusJSON(status))
}

func statusJSON(status Status) map[string]any {
	out := map[string]any{
		"id":                strconv.FormatInt(status.ID, 10),
		"author_id":         strconv.FormatInt(status.AuthorID, 10),
		"author_name":       status.AuthorName,
		"text":              status.Text,
		"expires_at":        status.ExpiresAt.UTC().Format(time.RFC3339),
		"created_at":        status.CreatedAt.UTC().Format(time.RFC3339),
		"responses":         status.Responses,
		"mine":              status.Mine,
		"responded":         status.Responded,
		"meeting_scheduled": status.MeetingScheduled,
	}
	if status.ClosedAt != nil {
		out["closed_at"] = status.ClosedAt.UTC().Format(time.RFC3339)
	}
	if status.Slotted {
		slots := make([]map[string]any, 0, len(status.Slots))
		for _, slot := range status.Slots {
			slots = append(slots, map[string]any{
				"id": strconv.FormatInt(slot.ID, 10), "starts_at": slot.StartsAt.UTC().Format(time.RFC3339),
				"ends_at": slot.EndsAt.UTC().Format(time.RFC3339), "votes": slot.Votes, "voted": slot.Voted,
			})
		}
		out["time_slots"] = slots
		if status.FinalSlotID != nil {
			out["final_slot_id"] = strconv.FormatInt(*status.FinalSlotID, 10)
		}
	}
	return out
}

func (h *Handler) feed(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	statuses, err := h.service.Feed(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	meetings, err := h.service.UpcomingMeetings(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]map[string]any, 0, len(statuses))
	for _, status := range statuses {
		out = append(out, statusJSON(status))
	}
	w.Header().Set("Cache-Control", "private, no-store")
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"statuses": out, "meetings": meetings})
}

type createRequest struct {
	Text        string          `json:"text"`
	ExpiresAt   string          `json:"expires_at"`
	Audience    []string        `json:"audience"`
	CommunityID string          `json:"community_id"`
	TimeSlots   []TimeSlotInput `json:"time_slots"`
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}

	var body createRequest
	if err := httpapi.DecodeJSON(w, r, &body, 16<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}

	expiresAt, err := time.Parse(time.RFC3339, body.ExpiresAt)
	if err != nil {
		httpapi.WriteError(w, httpapi.Validation(map[string]string{"expires_at": "Некорректное время"}, "Проверьте поля"))
		return
	}

	audience := Audience{}
	for _, raw := range body.Audience {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id <= 0 {
			httpapi.WriteError(w, httpapi.Validation(map[string]string{"audience": "Некорректный получатель"}, "Проверьте поля"))
			return
		}
		audience.Users = append(audience.Users, id)
	}
	if body.CommunityID != "" {
		id, err := strconv.ParseInt(body.CommunityID, 10, 64)
		if err != nil || id <= 0 {
			httpapi.WriteError(w, httpapi.Validation(map[string]string{"community_id": "Некорректное сообщество"}, "Проверьте поля"))
			return
		}
		audience.Community = &id
	}

	status, err := h.service.CreateWithTimeSlots(r.Context(), user.ID, body.Text, expiresAt, audience, body.TimeSlots)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, statusJSON(status))
}

func (h *Handler) respond(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	statusID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || statusID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.Respond(r.Context(), user.ID, statusID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) close(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	statusID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || statusID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.Close(r.Context(), user.ID, statusID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
