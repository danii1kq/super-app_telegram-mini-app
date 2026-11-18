package skid

import (
	"net/http"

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
	mux.Handle("GET /api/v1/skid/subscriptions", h.auth.Middleware(http.HandlerFunc(h.list)))
	mux.Handle("PUT /api/v1/skid/subscriptions/{section}", h.auth.Middleware(http.HandlerFunc(h.set)))
}
func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	out, err := h.service.Subscriptions(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, out)
}
func (h *Handler) set(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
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
		httpapi.WriteError(w, httpapi.BadRequest("missing_enabled", "Укажите состояние подписки"))
		return
	}
	if err := h.service.SetSubscription(r.Context(), user.ID, r.PathValue("section"), *body.Enabled); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	h.list(w, r)
}
