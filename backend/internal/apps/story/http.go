package story

import (
	"net/http"
	"strings"
	"unicode/utf8"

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
	mux.Handle("GET /api/v1/story/{story}", h.auth.Middleware(http.HandlerFunc(h.state)))
	mux.Handle("POST /api/v1/story/{story}/turn", h.auth.Middleware(http.HandlerFunc(h.turn)))
}

func (h *Handler) state(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	storyID := r.PathValue("story")
	if _, ok := campaigns[storyID]; !ok {
		httpapi.WriteError(w, httpapi.NotFound("История не найдена"))
		return
	}
	lang := r.URL.Query().Get("lang")
	if _, ok := languages[lang]; !ok {
		lang = "ru"
	}
	save, err := h.service.load(r.Context(), h.service.pool, user.ID, storyID, lang)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, h.service.snapshot(save))
}

type turnRequest struct {
	Action    string `json:"action"`
	Version   int    `json:"version"`
	Lang      string `json:"lang"`
	Consent   bool   `json:"consent"`
	LocalOnly bool   `json:"local_only"`
}

func (h *Handler) turn(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	storyID := r.PathValue("story")
	if _, ok := campaigns[storyID]; !ok {
		httpapi.WriteError(w, httpapi.NotFound("История не найдена"))
		return
	}
	var input turnRequest
	if err := httpapi.DecodeJSON(w, r, &input, 8<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if input.LocalOnly != h.service.generator.Local() {
		httpapi.WriteError(w, httpapi.Conflict("story_mode_changed", "Режим ведущего изменился. Обнови чат перед ходом"))
		return
	}
	if !input.LocalOnly && !input.Consent {
		httpapi.WriteError(w, httpapi.Forbidden("Подтверди отправку ходов ИИ-ведущему"))
		return
	}
	input.Action = strings.TrimSpace(input.Action)
	if _, ok := languages[input.Lang]; !ok || input.Version < 0 || input.Action == "" || utf8.RuneCountInString(input.Action) > 800 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_story_action", "Напиши действие длиной от 1 до 800 символов"))
		return
	}
	key, err := httpapi.RequestKey(r, true)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	save, err := h.service.turn(r.Context(), user.ID, storyID, key, input)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, h.service.snapshot(save))
}
