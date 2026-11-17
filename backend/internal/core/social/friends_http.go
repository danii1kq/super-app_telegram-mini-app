package social

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

type friendDTO struct {
	personDTO
	Since string `json:"since"`
}

type friendRequestDTO struct {
	ID        string    `json:"id"`
	Person    personDTO `json:"person"`
	Outgoing  bool      `json:"outgoing"`
	Version   int       `json:"version"`
	CreatedAt string    `json:"created_at"`
}

type relationDTO struct {
	State     string `json:"state"`
	Version   int    `json:"version,omitempty"`
	RequestID string `json:"request_id,omitempty"`
}

func toRelationDTO(relation Relation) relationDTO {
	dto := relationDTO{State: relation.State, Version: relation.Version}
	if relation.RequestID != 0 {
		dto.RequestID = strconv.FormatInt(relation.RequestID, 10)
	}
	return dto
}

func (h *Handler) registerFriends(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/friends", h.auth.Middleware(http.HandlerFunc(h.friends)))
	mux.Handle("DELETE /api/v1/friends/{id}", h.auth.Middleware(http.HandlerFunc(h.removeFriend)))
	mux.Handle("GET /api/v1/friend-requests", h.auth.Middleware(http.HandlerFunc(h.friendRequests)))
	mux.Handle("POST /api/v1/friend-requests", h.auth.Middleware(http.HandlerFunc(h.requestFriend)))
	mux.Handle("POST /api/v1/friend-requests/{id}/respond", h.auth.Middleware(http.HandlerFunc(h.respondFriendRequest)))
	mux.Handle("DELETE /api/v1/friend-requests/{id}", h.auth.Middleware(http.HandlerFunc(h.cancelFriendRequest)))
	mux.Handle("GET /api/v1/people/{id}/relation", h.auth.Middleware(http.HandlerFunc(h.relation)))
	mux.Handle("GET /api/v1/people/{id}/friends", h.auth.Middleware(http.HandlerFunc(h.personFriends)))
}

func (h *Handler) personFriends(w http.ResponseWriter, r *http.Request) {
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
	friends, visible, err := h.service.PersonFriends(r.Context(), user.ID, ownerID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]friendDTO, 0, len(friends))
	for _, friend := range friends {
		out = append(out, friendDTO{
			personDTO: toPersonDTO(friend.Person),
			Since:     friend.Since.UTC().Format("2006-01-02T15:04:05Z07:00"),
		})
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"friends": out, "visible": visible})
}

func (h *Handler) friends(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	before, err := cursorID(r.URL.Query().Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	friends, err := h.service.Friends(r.Context(), user.ID, r.URL.Query().Get("q"), before, limit+1)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if limit > 0 && len(friends) > limit {
		friends = friends[:limit]
		value := strconv.FormatInt(friends[limit-1].ID, 10)
		next = &value
	}
	out := make([]friendDTO, 0, len(friends))
	for _, friend := range friends {
		out = append(out, friendDTO{
			personDTO: toPersonDTO(friend.Person),
			Since:     friend.Since.UTC().Format("2006-01-02T15:04:05Z07:00"),
		})
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"friends": out, "next_before": next})
}

func (h *Handler) removeFriend(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	otherID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.RemoveFriend(r.Context(), user.ID, otherID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) friendRequests(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	outgoing := r.URL.Query().Get("direction") == "outgoing"
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	requests, err := h.service.FriendRequests(r.Context(), user.ID, outgoing, limit)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]friendRequestDTO, 0, len(requests))
	for _, item := range requests {
		out = append(out, friendRequestDTO{
			ID:        strconv.FormatInt(item.ID, 10),
			Person:    toPersonDTO(item.Person),
			Outgoing:  item.Outgoing,
			Version:   item.Version,
			CreatedAt: item.CreatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		})
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"requests": out})
}

type friendRequestInput struct {
	UserID string `json:"user_id"`
}

func (h *Handler) requestFriend(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body friendRequestInput
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	otherID, err := strconv.ParseInt(body.UserID, 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_user", "Некорректный пользователь"))
		return
	}
	relation, err := h.service.RequestFriend(r.Context(), user.ID, otherID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, toRelationDTO(relation))
}

type respondInput struct {
	Accept  bool `json:"accept"`
	Version int  `json:"version"`
}

func (h *Handler) respondFriendRequest(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	// The path id is the other person, not the request row: the pair is unique,
	// so the request is unambiguous and a stale row id cannot point elsewhere.
	otherID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body respondInput
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	relation, err := h.service.RespondFriendRequest(r.Context(), user.ID, otherID, body.Accept, body.Version)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, toRelationDTO(relation))
}

func (h *Handler) cancelFriendRequest(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	otherID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.CancelFriendRequest(r.Context(), user.ID, otherID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) relation(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	otherID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	relation, err := h.service.Relation(r.Context(), user.ID, otherID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, toRelationDTO(relation))
}
