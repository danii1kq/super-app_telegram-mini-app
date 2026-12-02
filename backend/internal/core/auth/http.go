package auth

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

// Handler exposes the auth endpoints.
type Handler struct {
	verifier *Verifier
	service  *Service
	limiter  *loginLimiter
}

func NewHandler(verifier *Verifier, service *Service, trustProxyIP bool) *Handler {
	// Twenty attempts per address per minute: a person retrying a broken client
	// stays under it, a script does not.
	return &Handler{verifier: verifier, service: service, limiter: newLoginLimiter(20, time.Minute, trustProxyIP)}
}

// Register mounts the public auth routes on mux.
func (h *Handler) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/v1/auth/telegram", h.limiter.guard(h.login))
	mux.HandleFunc("POST /api/v1/auth/logout", h.logout)
	mux.Handle("PUT /api/v1/me/rules/{scope}", h.service.SessionOnly(http.HandlerFunc(h.acceptRules)))
}

// TelegramLimited shares the login rate limit for endpoints that verify initData.
func (h *Handler) TelegramLimited(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(h.limiter.guard(next))
}

// BlockedTelegramUser proves ownership without creating a regular session.
func (h *Handler) BlockedTelegramUser(ctx context.Context, signed string) (int64, error) {
	data, err := h.verifier.Verify(signed)
	if err != nil {
		return 0, httpapi.Forbidden("Откройте Mini App заново, чтобы подтвердить вход")
	}
	var id int64
	err = h.service.pool.QueryRow(ctx, `SELECT id FROM users WHERE telegram_id_lookup=$1 AND status='blocked'`,
		h.service.index.Of(fmt.Sprintf("%d", data.TelegramID))).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, httpapi.NotFound("Блокировка не найдена")
	}
	return id, err
}

type loginRequest struct {
	InitData string `json:"init_data"`
}

type loginResponse struct {
	Token string `json:"token"`
	Me    meDTO  `json:"me"`
}

type meDTO struct {
	ID             string   `json:"id"`
	PublicName     string   `json:"public_name"`
	Username       string   `json:"username,omitempty"`
	Lang           string   `json:"lang"`
	Theme          string   `json:"theme"`
	Timezone       string   `json:"timezone"`
	Role           string   `json:"role"`
	FriendsVisible bool     `json:"friends_visible"`
	PinnedApps     []string `json:"pinned_apps"`
	SruZenAccess   bool     `json:"sruzen_access"`
	Rules          Rules    `json:"rules"`
}

// roleOrUser keeps the JSON honest: an empty role is the lowest one, never a
// missing field the client has to guess about.
func roleOrUser(role string) string {
	if role == "" {
		return "user"
	}
	return role
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	var body loginRequest
	if err := httpapi.DecodeJSON(w, r, &body, 64<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if body.InitData == "" {
		httpapi.WriteError(w, httpapi.BadRequest("missing_init_data", "Не передан initData"))
		return
	}

	data, err := h.verifier.Verify(body.InitData)
	if err != nil {
		httpapi.WriteError(w, httpapi.Unauthorized("Не удалось подтвердить вход через Telegram"))
		return
	}

	user, token, err := h.service.Login(r.Context(), data)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}

	settings, err := h.service.Settings(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}

	rules, err := h.service.rulesFor(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, loginResponse{
		Token: token,
		Me: meDTO{
			ID:             formatID(user.ID),
			PublicName:     user.PublicName,
			Username:       user.Username,
			Lang:           settings.Lang,
			Theme:          settings.Theme,
			Timezone:       settings.Timezone,
			Role:           roleOrUser(user.Role),
			FriendsVisible: settings.FriendsVisible,
			PinnedApps:     settings.Pinned,
			SruZenAccess:   user.SruZenAccess,
			Rules:          rules,
		},
	})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	if err := h.service.Logout(r.Context(), BearerToken(r)); err != nil {
		httpapi.WriteError(w, httpapi.Internal(err))
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// formatID renders a bigint as a string: JavaScript numbers lose precision
// above 2^53.
func formatID(id int64) string {
	const digits = "0123456789"
	if id == 0 {
		return "0"
	}
	negative := id < 0
	if negative {
		id = -id
	}
	var buffer [20]byte
	position := len(buffer)
	for id > 0 {
		position--
		buffer[position] = digits[id%10]
		id /= 10
	}
	if negative {
		position--
		buffer[position] = '-'
	}
	return string(buffer[position:])
}
