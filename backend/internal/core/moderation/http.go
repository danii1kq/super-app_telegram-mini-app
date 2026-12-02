package moderation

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

// Register mounts the public report and block routes, the moderator routes and
// the admin routes. Each group has its own minimum role.
func (h *Handler) Register(mux *http.ServeMux) {
	// Any signed-in user.
	mux.Handle("POST /api/v1/reports", h.auth.Middleware(http.HandlerFunc(h.createReport)))
	mux.Handle("GET /api/v1/me/moderation", h.auth.SessionOnly(http.HandlerFunc(h.myHistory)))
	mux.Handle("GET /api/v1/me/moderation/appeals", h.auth.SessionOnly(http.HandlerFunc(h.myAppeals)))
	mux.Handle("POST /api/v1/me/moderation/appeals", h.auth.SessionOnly(http.HandlerFunc(h.createAppeal)))
	mux.Handle("POST /api/v1/blocks", h.auth.Middleware(http.HandlerFunc(h.block)))
	mux.Handle("DELETE /api/v1/blocks/{id}", h.auth.Middleware(http.HandlerFunc(h.unblock)))

	// Moderator and above.
	mux.Handle("GET /api/v1/mod/reports", h.service.RequireRole(h.auth, RoleModerator, h.listReports))
	mux.Handle("GET /api/v1/mod/appeals", h.service.RequireRole(h.auth, RoleModerator, h.modAppeals))
	mux.Handle("POST /api/v1/mod/appeals/{id}/resolve", h.service.RequireRole(h.auth, RoleModerator, h.reviewAppeal))
	mux.Handle("POST /api/v1/mod/reports/{id}/resolve", h.service.RequireRole(h.auth, RoleModerator, h.resolveReport))
	mux.Handle("POST /api/v1/mod/posts/{id}/hide", h.service.RequireRole(h.auth, RoleModerator, h.hidePost))
	mux.Handle("POST /api/v1/mod/posts/{id}/restore", h.service.RequireRole(h.auth, RoleModerator, h.restorePost))
	mux.Handle("POST /api/v1/mod/comments/{id}/hide", h.service.RequireRole(h.auth, RoleModerator, h.hideComment))
	mux.Handle("POST /api/v1/mod/comments/{id}/restore", h.service.RequireRole(h.auth, RoleModerator, h.restoreComment))
	mux.Handle("POST /api/v1/mod/art/posts/{id}/hide", h.service.RequireRole(h.auth, RoleModerator, h.targetAction("art_post", true)))
	mux.Handle("POST /api/v1/mod/art/posts/{id}/restore", h.service.RequireRole(h.auth, RoleModerator, h.targetAction("art_post", false)))
	mux.Handle("POST /api/v1/mod/art/comments/{id}/hide", h.service.RequireRole(h.auth, RoleModerator, h.targetAction("art_comment", true)))
	mux.Handle("POST /api/v1/mod/art/comments/{id}/restore", h.service.RequireRole(h.auth, RoleModerator, h.targetAction("art_comment", false)))
	mux.Handle("POST /api/v1/mod/users/{id}/warn", h.service.RequireRole(h.auth, RoleModerator, h.warn))
	mux.Handle("POST /api/v1/mod/users/{id}/mute", h.service.RequireRole(h.auth, RoleModerator, h.mute))

	// Admin only.
	mux.Handle("GET /api/v1/admin/users", h.service.RequireRole(h.auth, RoleAdmin, h.searchUsers))
	mux.Handle("PUT /api/v1/admin/users/{id}/sruzen-access", h.service.RequireRole(h.auth, RoleAdmin, h.setSruZenAccess))
	mux.Handle("POST /api/v1/admin/users/{id}/role", h.service.RequireRole(h.auth, RoleAdmin, h.setRole))
	mux.Handle("POST /api/v1/admin/users/{id}/ban", h.service.RequireRole(h.auth, RoleAdmin, h.ban))
	mux.Handle("POST /api/v1/admin/users/{id}/unban", h.service.RequireRole(h.auth, RoleAdmin, h.unban))
	mux.Handle("GET /api/v1/admin/audit", h.service.RequireRole(h.auth, RoleAdmin, h.audit))
}

func (h *Handler) createReport(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body struct {
		TargetKind string `json:"target_kind"`
		TargetID   string `json:"target_id"`
		Reason     string `json:"reason"`
		Category   string `json:"category"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 8<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	targetID, err := strconv.ParseInt(body.TargetID, 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_target", "Некорректный объект"))
		return
	}
	if body.TargetKind == "art_post" || body.TargetKind == "art_profile" || body.TargetKind == "art_comment" {
		if err := auth.CheckArtRules(user); err != nil {
			httpapi.WriteError(w, err)
			return
		}
	}
	report, err := h.service.CreateReport(r.Context(), user.ID, body.TargetKind, targetID, body.Reason, body.Category)
	if err != nil {
		if apiErr, ok := err.(*httpapi.Error); ok && apiErr.Status == http.StatusTooManyRequests {
			w.Header().Set("Retry-After", "60")
		}
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"id": strconv.FormatInt(report.ID, 10), "state": report.State})
}

func (h *Handler) block(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body struct {
		UserID string `json:"user_id"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	target, err := strconv.ParseInt(body.UserID, 10, 64)
	if err != nil || target == user.ID {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_user", "Некорректный пользователь"))
		return
	}
	if _, err := h.service.pool.Exec(r.Context(),
		`INSERT INTO social_blocks (blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
		user.ID, target); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) unblock(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	target, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if _, err := h.service.pool.Exec(r.Context(),
		`DELETE FROM social_blocks WHERE blocker_id=$1 AND blocked_id=$2`, user.ID, target); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) listReports(w http.ResponseWriter, r *http.Request) {
	before, err := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	if r.URL.Query().Get("before") == "" {
		before = 0
		err = nil
	}
	if err != nil || before < 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_cursor", "Некорректная страница"))
		return
	}
	reports, err := h.service.Reports(r.Context(), r.URL.Query().Get("state"), 21, before)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if len(reports) > 20 {
		reports = reports[:20]
		value := strconv.FormatInt(reports[19].ID, 10)
		next = &value
	}
	out := make([]map[string]any, 0, len(reports))
	for _, item := range reports {
		entry := map[string]any{
			"id":             strconv.FormatInt(item.ID, 10),
			"target_kind":    item.TargetKind,
			"target_hidden":  item.TargetHidden,
			"target_id":      strconv.FormatInt(item.TargetID, 10),
			"reason":         item.Reason,
			"category":       item.Category,
			"target_user_id": strconv.FormatInt(item.TargetUserID, 10),
			"target_name":    item.TargetName,
			"state":          item.State,
			"created_at":     item.CreatedAt.UTC().Format(time.RFC3339),
		}
		if item.ResolvedAt != nil {
			entry["resolved_at"] = item.ResolvedAt.UTC().Format(time.RFC3339)
		}
		if item.ResolutionNote != "" {
			entry["resolution_note"] = item.ResolutionNote
		}
		out = append(out, entry)
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"reports": out, "next_before": next})
}

func (h *Handler) resolveReport(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	reportID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body struct {
		State string `json:"state"`
		Note  string `json:"note"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.ResolveReport(r.Context(), user.ID, reportID, body.State, body.Note); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// targetAction builds the hide/restore handlers, which differ only in the kind.
func (h *Handler) targetAction(kind string, hide bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, ok := auth.UserFrom(r.Context())
		if !ok {
			httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
			return
		}
		targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
			return
		}
		if hide {
			var body struct {
				Reason string `json:"reason"`
			}
			if r.ContentLength != 0 {
				if err := httpapi.DecodeJSON(w, r, &body, 6<<10); err != nil {
					httpapi.WriteError(w, err)
					return
				}
			}
			err = h.service.HideTarget(r.Context(), user.ID, kind, targetID, body.Reason)
		} else {
			err = h.service.RestoreTarget(r.Context(), user.ID, kind, targetID)
		}
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}

func (h *Handler) hidePost(w http.ResponseWriter, r *http.Request) {
	h.targetAction("post", true)(w, r)
}
func (h *Handler) restorePost(w http.ResponseWriter, r *http.Request) {
	h.targetAction("post", false)(w, r)
}
func (h *Handler) hideComment(w http.ResponseWriter, r *http.Request) {
	h.targetAction("comment", true)(w, r)
}
func (h *Handler) restoreComment(w http.ResponseWriter, r *http.Request) {
	h.targetAction("comment", false)(w, r)
}

func (h *Handler) warn(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body struct {
		Note     string `json:"note"`
		ReportID string `json:"report_id"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.ReportAuthor(r.Context(), body.ReportID, targetID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.Warn(r.Context(), user.ID, targetID, body.Note); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) mute(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body struct {
		Reason   string `json:"reason"`
		ReportID string `json:"report_id"`
		Duration int    `json:"duration_hours"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.ReportAuthor(r.Context(), body.ReportID, targetID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if body.Duration < 1 || body.Duration > 720 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_duration", "Укажите срок от 1 до 720 часов"))
		return
	}
	if err := h.service.Restrict(r.Context(), user.ID, targetID, "mute", body.Reason, time.Duration(body.Duration)*time.Hour); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) searchUsers(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query().Get("q")
	rows, err := h.service.pool.Query(r.Context(),
		`SELECT id, public_name, coalesce(username,''), role, status, sruzen_access
		   FROM users
		  WHERE status <> 'deleted'
		    AND ($1 = '' OR public_name ILIKE '%'||$1||'%' OR coalesce(username,'') ILIKE '%'||$1||'%')
		  ORDER BY public_name
		  LIMIT 50`, query)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0, 16)
	for rows.Next() {
		var id int64
		var name, username, role, status string
		var granted bool
		if err := rows.Scan(&id, &name, &username, &role, &status, &granted); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		out = append(out, map[string]any{
			"id": strconv.FormatInt(id, 10), "public_name": name,
			"username": username, "role": role, "status": status,
			"sruzen_access":         status == "active" && (role == string(RoleAdmin) || granted),
			"sruzen_access_granted": granted,
		})
	}
	if err := rows.Err(); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"users": out})
}

func (h *Handler) setRole(w http.ResponseWriter, r *http.Request) {
	targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body struct {
		Role string `json:"role"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.SetRole(r.Context(), targetID, Role(body.Role)); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) ban(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || targetID == user.ID {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.Restrict(r.Context(), user.ID, targetID, "ban", body.Reason, 0); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) unban(w http.ResponseWriter, r *http.Request) {
	targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.Lift(r.Context(), targetID, "ban"); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) audit(w http.ResponseWriter, r *http.Request) {
	rows, err := h.service.pool.Query(r.Context(),
		`SELECT a.id, a.moderator_id, coalesce(u.public_name,''), a.target_kind, a.target_id, a.action,
		        coalesce(a.note,''), a.created_at
		   FROM social_moderation_actions a
		   LEFT JOIN users u ON u.id = a.moderator_id
		  ORDER BY a.created_at DESC
		  LIMIT 200`)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0, 32)
	for rows.Next() {
		var id, moderatorID, targetID int64
		var moderatorName, kind, action, note string
		var createdAt time.Time
		if err := rows.Scan(&id, &moderatorID, &moderatorName, &kind, &targetID, &action, &note, &createdAt); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		out = append(out, map[string]any{
			"id": strconv.FormatInt(id, 10), "moderator": moderatorName,
			"target_kind": kind, "target_id": strconv.FormatInt(targetID, 10),
			"action": action, "note": note, "created_at": createdAt.UTC().Format(time.RFC3339),
		})
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"actions": out})
}
