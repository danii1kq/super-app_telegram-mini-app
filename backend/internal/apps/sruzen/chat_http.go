package sruzen

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func (h *Handler) registerChat(handle func(string, string, http.HandlerFunc)) {
	handle(http.MethodGet, "/api/v1/chat/sessions", h.chatSessions)
	handle(http.MethodPost, "/api/v1/chat/sessions", h.addChatSession)
	handle(http.MethodGet, "/api/v1/chat/sessions/{id}/messages", h.chatMessages)
	handle(http.MethodPost, "/api/v1/chat", h.send)
	handle(http.MethodDelete, "/api/v1/chat/sessions/{id}", h.removeChatSession)
	handle(http.MethodGet, "/api/v1/chat/memory", h.chatMemory)
	handle(http.MethodPatch, "/api/v1/chat/memory", h.changeChatMemory)
	handle(http.MethodDelete, "/api/v1/chat/memory", h.clearHistory)
}

func (h *Handler) chatSessions(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	sessions, next, err := h.service.sessions(r.Context(), user.ID, r.URL.Query().Get("before"))
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, struct {
		Sessions []chatSession `json:"sessions"`
		Next     string        `json:"next_before,omitempty"`
	}{sessions, next})
}

func (h *Handler) addChatSession(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	var body struct {
		Title string `json:"title"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		writeZenError(w, err)
		return
	}
	session, err := h.service.createSession(r.Context(), user.ID, body.Title)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, map[string]chatSession{"session": session})
}

func (h *Handler) chatMessages(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := sessionPathID(r)
	if err != nil {
		writeZenError(w, err)
		return
	}
	var before int64
	if cursor := r.URL.Query().Get("before"); cursor != "" {
		before, err = strconv.ParseInt(cursor, 10, 64)
		if err != nil || before < 1 {
			writeZenError(w, invalidChatCursor())
			return
		}
	}
	messages, next, err := h.service.sessionHistory(r.Context(), user.ID, id, before)
	if err != nil {
		writeZenError(w, err)
		return
	}
	out := make([]messageDTO, 0, len(messages))
	for _, message := range messages {
		out = append(out, toMessageDTO(message))
	}
	nextCursor := ""
	if next != 0 {
		nextCursor = strconv.FormatInt(next, 10)
	}
	httpapi.WriteJSON(w, http.StatusOK, struct {
		Messages []messageDTO `json:"messages"`
		Next     string       `json:"next_before,omitempty"`
	}{out, nextCursor})
}

func (h *Handler) removeChatSession(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := sessionPathID(r)
	if err == nil {
		err = h.service.deleteSession(r.Context(), user.ID, id)
	}
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func sessionPathID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		return 0, httpapi.BadRequest("zen_invalid_session", "Некорректный чат SruZen")
	}
	return id, nil
}

func (h *Handler) chatMemory(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	state, err := h.service.getMemory(r.Context(), user.ID)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]memoryState{"memory": state})
}

func (h *Handler) changeChatMemory(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	var change memoryUpdate
	if err := httpapi.DecodeJSON(w, r, &change, 14<<10); err != nil {
		writeZenError(w, err)
		return
	}
	state, err := h.service.updateMemory(r.Context(), user.ID, change)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]memoryState{"memory": state})
}
