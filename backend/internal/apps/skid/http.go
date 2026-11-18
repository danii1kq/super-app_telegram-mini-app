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
	mux.Handle("GET /api/v1/skid/watches", h.auth.Middleware(http.HandlerFunc(h.watches)))
	mux.Handle("PUT /api/v1/skid/watches/{offer}", h.auth.Middleware(http.HandlerFunc(h.setWatch)))
	mux.Handle("DELETE /api/v1/skid/watches/{offer}", h.auth.Middleware(http.HandlerFunc(h.deleteWatch)))
	mux.Handle("GET /api/v1/skid/offers/{offer}/history", h.auth.Middleware(http.HandlerFunc(h.history)))
}

func (h *Handler) watches(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	out, err := h.service.Watches(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, out)
}
func (h *Handler) setWatch(w http.ResponseWriter, r *http.Request) {
	var body struct {
		TargetPrice *int64 `json:"target_price"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if body.TargetPrice == nil {
		httpapi.WriteError(w, httpapi.BadRequest("missing_target", "Укажите нужную цену"))
		return
	}
	user, _ := auth.UserFrom(r.Context())
	if err := h.service.SetWatch(r.Context(), user.ID, r.PathValue("offer"), body.TargetPrice); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	h.watches(w, r)
}
func (h *Handler) deleteWatch(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	if err := h.service.SetWatch(r.Context(), user.ID, r.PathValue("offer"), nil); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	h.watches(w, r)
}
func (h *Handler) history(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.History(r.Context(), r.PathValue("offer"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, out)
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
