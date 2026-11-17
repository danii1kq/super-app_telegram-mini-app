package tinder

import (
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
)

type Handler struct {
	service *Service
	auth    *auth.Service
}

func NewHandler(service *Service, authService *auth.Service) *Handler {
	return &Handler{service: service, auth: authService}
}

func (h *Handler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/tinder/profile", h.auth.Middleware(http.HandlerFunc(h.ownProfile)))
	mux.Handle("PUT /api/v1/tinder/profile", h.auth.Middleware(http.HandlerFunc(h.saveProfile)))
	mux.Handle("GET /api/v1/tinder/deck", h.auth.Middleware(http.HandlerFunc(h.deck)))
	mux.Handle("POST /api/v1/tinder/likes", h.auth.Middleware(http.HandlerFunc(h.like)))
	mux.Handle("POST /api/v1/tinder/passes", h.auth.Middleware(http.HandlerFunc(h.pass)))
	mux.Handle("DELETE /api/v1/tinder/passes/{id}", h.auth.Middleware(http.HandlerFunc(h.removePass)))
	mux.Handle("GET /api/v1/tinder/matches", h.auth.Middleware(http.HandlerFunc(h.matches)))
	mux.Handle("DELETE /api/v1/tinder/matches/{id}", h.auth.Middleware(http.HandlerFunc(h.unmatch)))
	mux.Handle("GET /api/v1/tinder/likes", h.auth.Middleware(http.HandlerFunc(h.likes)))
	mux.Handle("GET /api/v1/tinder/cards/{id}", h.auth.Middleware(http.HandlerFunc(h.card)))
	mux.Handle("POST /api/v1/tinder/photo", h.auth.Middleware(http.HandlerFunc(h.uploadPhoto)))
	mux.Handle("DELETE /api/v1/tinder/photo", h.auth.Middleware(http.HandlerFunc(h.deletePhoto)))
	mux.Handle("GET /api/v1/tinder/photo/{id}", h.auth.Middleware(http.HandlerFunc(h.photo)))
	mux.Handle("DELETE /api/v1/tinder/profile", h.auth.Middleware(http.HandlerFunc(h.deactivate)))
	mux.Handle("GET /api/v1/tinder/bot-access", h.auth.Middleware(http.HandlerFunc(h.botAccess)))
	mux.Handle("POST /api/v1/tinder/bot-access", h.auth.Middleware(http.HandlerFunc(h.botAccess)))
}

// botAccess reads and writes the two Tinder notification switches. GET returns
// the current state; POST changes only the fields that were sent. The opt-in is
// the master switch for all bot messages, so turning either one on sets it too.
func (h *Handler) botAccess(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	if r.Method == http.MethodPost {
		var body struct {
			Like  *bool `json:"like"`
			Match *bool `json:"match"`
		}
		if err := httpapi.DecodeJSON(w, r, &body, 1024); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		if body.Like == nil && body.Match == nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_setting", "Укажите настройку уведомлений"))
			return
		}
		_, err := h.service.pool.Exec(r.Context(),
			`UPDATE user_settings
			    SET tinder_like_notifications=coalesce($2,tinder_like_notifications),
			        tinder_match_notifications=coalesce($3,tinder_match_notifications),
			        bot_notifications_opt_in=bot_notifications_opt_in OR coalesce($2,false) OR coalesce($3,false)
			  WHERE user_id=$1`, user.ID, body.Like, body.Match)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
	}
	var like, match, optIn bool
	if err := h.service.pool.QueryRow(r.Context(),
		`SELECT tinder_like_notifications,tinder_match_notifications,bot_notifications_opt_in FROM user_settings WHERE user_id=$1`,
		user.ID).Scan(&like, &match, &optIn); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, 200, map[string]any{"like": like, "match": match, "opt_in": optIn})
}

// uploadPhoto takes a raw image body, the same shape split uses for receipts:
// one binary body keeps the size limit exact and the handler small.
func (h *Handler) uploadPhoto(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	releaseUpload, acquired := media.TryAcquireUpload()
	if !acquired {
		w.Header().Set("Retry-After", "5")
		httpapi.WriteError(w, &httpapi.Error{Status: http.StatusTooManyRequests, Code: "photo_busy", Message: "Обработка фото занята, попробуйте ещё раз"})
		return
	}
	defer releaseUpload()
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxPhotoBytes+1))
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("unreadable_body", "Не удалось прочитать файл"))
		return
	}
	mime, err := h.service.SavePhoto(r.Context(), user.ID, raw)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"ok": true, "mime": mime})
}

func (h *Handler) photo(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	ownerID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	data, mime, err := h.service.Photo(r.Context(), user.ID, ownerID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", mime)
	// A replaced photo must show up immediately: the client appends the
	// version to the URL, and this header keeps the old bytes from lingering.
	w.Header().Set("Cache-Control", "private, no-cache")
	_, _ = w.Write(data)
}

func cardJSON(card Card) map[string]any {
	return map[string]any{
		"user_id":       strconv.FormatInt(card.UserID, 10),
		"name":          card.Name,
		"username":      card.Username,
		"bio":           card.Bio,
		"photo_url":     card.PhotoURL,
		"university":    card.University,
		"gender":        card.Gender,
		"age":           card.Age,
		"likes_you":     card.LikesYou,
		"has_photo":     card.HasPhoto,
		"photo_version": card.PhotoVersion,
		"created_at":    card.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func (h *Handler) ownProfile(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	profile, exists, err := h.service.OwnProfile(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	likes, err := h.service.LikesMe(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if !exists {
		httpapi.WriteJSON(w, http.StatusOK, map[string]any{"profile": nil, "likes_me": likes})
		return
	}
	hasPhoto, err := h.service.HasPhoto(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{
		"profile": map[string]any{
			"user_id":    strconv.FormatInt(profile.UserID, 10),
			"bio":        profile.Bio,
			"photo_url":  profile.PhotoURL,
			"has_photo":  hasPhoto,
			"university": profile.University,
			"gender":     profile.Gender,
			"seeking":    seekingOrEmpty(profile.Seeking),
			"age":        profile.Age,
			"active":     profile.Active,
		},
		"likes_me": likes,
	})
}

type profileRequest struct {
	Bio        string   `json:"bio"`
	PhotoURL   string   `json:"photo_url"`
	University string   `json:"university"`
	Gender     string   `json:"gender"`
	Seeking    []string `json:"seeking"`
	Age        int      `json:"age"`
	Active     *bool    `json:"active"`
}

// seekingOrEmpty keeps the JSON shape stable: a nil slice would marshal as null
// and the client would have to handle two empty cases.
func seekingOrEmpty(values []string) []string {
	if values == nil {
		return []string{}
	}
	return values
}

func (h *Handler) saveProfile(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body profileRequest
	if err := httpapi.DecodeJSON(w, r, &body, 16<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	active := true
	if body.Active != nil {
		active = *body.Active
	}
	profile, err := h.service.SaveProfile(r.Context(), user.ID, body.Bio, body.PhotoURL, body.University, body.Gender, body.Seeking, body.Age, active)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	hasPhoto, err := h.service.HasPhoto(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{
		"profile": map[string]any{
			"user_id":    strconv.FormatInt(profile.UserID, 10),
			"bio":        profile.Bio,
			"photo_url":  profile.PhotoURL,
			"has_photo":  hasPhoto,
			"university": profile.University,
			"gender":     profile.Gender,
			"seeking":    seekingOrEmpty(profile.Seeking),
			"age":        profile.Age,
			"active":     profile.Active,
		},
	})
}

func (h *Handler) deck(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	cards, err := h.service.Deck(r.Context(), user.ID, limit, offset)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]map[string]any, 0, len(cards))
	for _, card := range cards {
		out = append(out, cardJSON(card))
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"cards": out})
}

type targetRequest struct {
	UserID string `json:"user_id"`
}

func (h *Handler) like(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body targetRequest
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	target, err := strconv.ParseInt(body.UserID, 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	matched, matchID, err := h.service.Like(r.Context(), user.ID, target)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := map[string]any{"matched": matched}
	if matched {
		out["match_id"] = strconv.FormatInt(matchID, 10)
	}
	httpapi.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) pass(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body targetRequest
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	target, err := strconv.ParseInt(body.UserID, 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.Pass(r.Context(), user.ID, target); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) matches(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	list, err := h.service.Matches(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]map[string]any, 0, len(list))
	for _, item := range list {
		out = append(out, map[string]any{
			"id":            strconv.FormatInt(item.ID, 10),
			"partner_id":    strconv.FormatInt(item.PartnerID, 10),
			"name":          item.Name,
			"username":      item.Username,
			"photo_url":     item.PhotoURL,
			"has_photo":     item.HasPhoto,
			"photo_version": item.PhotoVersion,
			"created_at":    item.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"matches": out})
}

func (h *Handler) deletePhoto(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	if err := h.service.DeletePhoto(r.Context(), user.ID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) deactivate(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	if err := h.service.DeactivateProfile(r.Context(), user.ID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) removePass(w http.ResponseWriter, r *http.Request) {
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
	if err := h.service.RemovePass(r.Context(), user.ID, target); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) unmatch(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	matchID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.Unmatch(r.Context(), user.ID, matchID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) likes(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	list, err := h.service.LikesMeList(r.Context(), user.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]map[string]any, 0, len(list))
	for _, item := range list {
		out = append(out, map[string]any{
			"user_id":    strconv.FormatInt(item.UserID, 10),
			"name":       item.Name,
			"username":   item.Username,
			"bio":        item.Bio,
			"has_photo":  item.HasPhoto,
			"created_at": item.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"likes": out})
}

func (h *Handler) card(w http.ResponseWriter, r *http.Request) {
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
	card, err := h.service.CardByID(r.Context(), user.ID, target)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, cardJSON(card))
}
