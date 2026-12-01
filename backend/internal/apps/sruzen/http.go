package sruzen

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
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
	handle := func(method, path string, next http.HandlerFunc) {
		mux.Handle(method+" "+path, h.private(next))
	}
	handle(http.MethodGet, "/api/v1/sruzen/consent", h.consent)
	handle(http.MethodPut, "/api/v1/sruzen/consent", h.acceptConsent)
	handle(http.MethodGet, "/api/v1/sruzen/history", h.history)
	handle(http.MethodPost, "/api/v1/sruzen/messages", h.send)
	h.registerChat(handle)

	// Data erasure stays available to the owner after access or consent is revoked.
	mux.Handle("DELETE /api/v1/sruzen/consent", h.auth.SessionOnly(http.HandlerFunc(h.revokeConsent)))
	mux.Handle("DELETE /api/v1/sruzen/consent/revoke", h.auth.SessionOnly(http.HandlerFunc(h.revokeConsent)))
	mux.Handle("DELETE /api/v1/sruzen/history", h.auth.SessionOnly(http.HandlerFunc(h.clearHistory)))
	mux.Handle("DELETE /api/v1/chat/memory", h.auth.SessionOnly(http.HandlerFunc(h.clearHistory)))
}

func (h *Handler) private(next http.HandlerFunc) http.Handler {
	return h.auth.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		user, _ := auth.UserFrom(r.Context())
		if !user.SruZenAccess {
			writeZenError(w, ErrAccessRequired)
			return
		}
		if user.Role == "admin" {
			r = r.WithContext(context.WithValue(r.Context(), previewContextKey{}, true))
		}
		next(w, r)
	}))
}

type messageDTO struct {
	ID        string `json:"id"`
	Role      string `json:"role"`
	Text      string `json:"text"`
	CreatedAt string `json:"created_at"`
	ExpiresAt string `json:"expires_at"`
	IsCrisis  bool   `json:"is_crisis,omitempty"`
}

func toMessageDTO(message Message) messageDTO {
	return messageDTO{
		ID: strconv.FormatInt(message.ID, 10), Role: message.Role, Text: message.Text,
		CreatedAt: message.CreatedAt.UTC().Format(time.RFC3339Nano),
		ExpiresAt: message.ExpiresAt.UTC().Format(time.RFC3339Nano), IsCrisis: message.Crisis,
	}
}

type consentDTO struct {
	Accepted          bool `json:"accepted"`
	Version           int  `json:"version"`
	RequiredVersion   int  `json:"required_version"`
	GenerationEnabled bool `json:"generation_enabled"`
	TestAdapter       bool `json:"test_adapter"`
	DeepSeekCheck     bool `json:"deepseek_check,omitempty"`
}

func toConsentDTO(consent Consent) consentDTO {
	return consentDTO{Accepted: consent.Accepted, Version: consent.Version, RequiredVersion: consent.RequiredVersion,
		GenerationEnabled: consent.GenerationEnabled, TestAdapter: consent.TestAdapter, DeepSeekCheck: consent.DeepSeekCheck}
}

func (h *Handler) consent(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	consent, err := h.service.Consent(r.Context(), user.ID)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"consent": toConsentDTO(consent)})
}

func (h *Handler) acceptConsent(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body struct {
		Version int `json:"version"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		writeZenError(w, err)
		return
	}
	consent, err := h.service.AcceptConsent(r.Context(), user.ID, body.Version)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"consent": toConsentDTO(consent)})
}

func (h *Handler) revokeConsent(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	if err := h.service.RevokeConsent(r.Context(), user.ID); err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) history(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	messages, err := h.service.History(r.Context(), user.ID)
	if err != nil {
		writeZenError(w, err)
		return
	}
	out := make([]messageDTO, 0, len(messages))
	for _, message := range messages {
		out = append(out, toMessageDTO(message))
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"messages": out})
}

func (h *Handler) send(w http.ResponseWriter, r *http.Request) {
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
		Text      string `json:"text"`
		Language  string `json:"language"`
		SessionID string `json:"session_id"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 24<<10); err != nil {
		writeZenError(w, err)
		return
	}
	if strings.TrimSpace(body.Text) == "" {
		writeZenError(w, httpapi.Validation(map[string]string{"text": "Введите сообщение"}, "Проверьте сообщение"))
		return
	}
	var sessionID int64
	if r.URL.Path == "/api/v1/chat" {
		sessionID, err = strconv.ParseInt(body.SessionID, 10, 64)
		if err != nil || sessionID < 1 {
			writeZenError(w, httpapi.BadRequest("zen_invalid_session", "Выберите чат SruZen"))
			return
		}
	}
	result, err := h.service.sendToSession(r.Context(), user.ID, sessionID, key, body.Text, body.Language)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{
		"message": toMessageDTO(result.Message), "user_message": toMessageDTO(result.UserMessage),
		"crisis": result.Crisis, "isCrisis": result.Crisis, "help": result.Help, "generation_enabled": result.GenerationEnabled,
	})
}

func (h *Handler) clearHistory(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		writeZenError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	if err := h.service.ClearHistory(r.Context(), user.ID); err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func writeZenError(w http.ResponseWriter, err error) {
	if errors.Is(err, ErrRateLimited) {
		w.Header().Set("Retry-After", "60")
	}
	if errors.Is(err, context.Canceled) {
		httpapi.WriteError(w, &httpapi.Error{Status: http.StatusConflict, Code: "zen_cancelled", Message: "Запрос SruZen отменён"})
		return
	}
	var apiError *httpapi.Error
	if errors.As(err, &apiError) {
		httpapi.WriteError(w, apiError)
		return
	}
	// Keep database/provider details, request text and keys out of logs.
	httpapi.WriteError(w, httpapi.Internal(internalError()))
}
