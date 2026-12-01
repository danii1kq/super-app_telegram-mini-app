package sruzen

import (
	"net/http"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/moderation"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

type reportDTO struct {
	ID        string     `json:"id"`
	Status    string     `json:"status"`
	Category  string     `json:"category"`
	CreatedAt string     `json:"created_at"`
	Technical *Technical `json:"technical,omitempty"`
	Excerpt   *struct {
		UserText      string `json:"user_text"`
		AssistantText string `json:"assistant_text"`
	} `json:"excerpt,omitempty"`
}

func toReportDTO(report Report, withExcerpt bool) reportDTO {
	dto := reportDTO{ID: strconv.FormatInt(report.ID, 10), Status: report.Status, Category: report.Category,
		CreatedAt: report.CreatedAt.UTC().Format(time.RFC3339Nano)}
	if report.Technical.Client != "" || report.Technical.Language != "" {
		technical := report.Technical
		dto.Technical = &technical
	}
	if withExcerpt && report.HasExcerpt {
		dto.Excerpt = &struct {
			UserText      string `json:"user_text"`
			AssistantText string `json:"assistant_text"`
		}{UserText: report.UserText, AssistantText: report.AssistantText}
	}
	return dto
}

func (h *Handler) RegisterReports(mux *http.ServeMux) {
	mux.Handle("POST /api/v1/sruzen/reports", h.private(h.createReport))
}

func (h *Handler) RegisterAdmin(mux *http.ServeMux, moderator *moderation.Service) {
	private := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private, no-store")
			next(w, r)
		}
	}
	mux.Handle("GET /api/v1/admin/sruzen/reports", moderator.RequireRole(h.auth, moderation.RoleAdmin, private(h.listReports)))
	mux.Handle("POST /api/v1/admin/sruzen/reports/{id}/status", moderator.RequireRole(h.auth, moderation.RoleAdmin, private(h.setReportStatus)))
	mux.Handle("POST /api/v1/admin/sruzen/deepseek-check", moderator.RequireRole(h.auth, moderation.RoleAdmin, private(h.deepSeekCheck)))
	mux.Handle("GET /api/v1/admin/sruzen/provider-status", moderator.RequireRole(h.auth, moderation.RoleAdmin, private(h.deepSeekStatus)))
	mux.Handle("POST /api/v1/mod/sruzen/deepseek-check", moderator.RequireRole(h.auth, moderation.RoleModerator, private(h.deepSeekCheck)))
	mux.Handle("GET /api/v1/mod/sruzen/provider-status", moderator.RequireRole(h.auth, moderation.RoleModerator, private(h.deepSeekStatus)))
}

func (h *Handler) createReport(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	key, err := httpapi.RequestKey(r, true)
	if err != nil {
		writeZenError(w, err)
		return
	}
	var body struct {
		MessageID   string `json:"message_id"`
		Category    string `json:"category"`
		IncludePair bool   `json:"include_pair"`
		Pair        *struct {
			UserMessageID      string `json:"user_message_id"`
			AssistantMessageID string `json:"assistant_message_id"`
		} `json:"pair"`
		Technical *Technical `json:"technical"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 16<<10); err != nil {
		writeZenError(w, err)
		return
	}
	input := ReportInput{MessageID: body.MessageID, Category: body.Category, IncludePair: body.IncludePair}
	if body.Pair != nil {
		input.UserID, input.AssistantID = body.Pair.UserMessageID, body.Pair.AssistantMessageID
	}
	if body.Technical != nil {
		input.Technical = *body.Technical
	}
	report, err := h.service.CreateReport(r.Context(), user.ID, key, input)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"report": toReportDTO(report, false)})
}

func (h *Handler) listReports(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	reports, err := h.service.Reports(r.Context(), user.ID, r.URL.Query().Get("status"))
	if err != nil {
		writeZenError(w, err)
		return
	}
	out := make([]reportDTO, 0, len(reports))
	for _, report := range reports {
		out = append(out, toReportDTO(report, true))
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"reports": out})
}

func (h *Handler) setReportStatus(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		writeZenError(w, httpapi.BadRequest("zen_invalid_report", "Некорректное обращение"))
		return
	}
	var body struct {
		Status string `json:"status"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		writeZenError(w, err)
		return
	}
	report, err := h.service.SetReportStatus(r.Context(), user.ID, id, body.Status)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"report": toReportDTO(report, true)})
}
