package api

import (
	"crypto/subtle"
	"net/http"
	"time"

	"github.com/srunal/srunal-go/internal/service"
)

func (s *Server) handleOperatorBind(w http.ResponseWriter, r *http.Request) {
	if s.cfg.Bot.RelaySecret == "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-SruNal-Relay-Secret")), []byte(s.cfg.Bot.RelaySecret)) != 1 {
		writeError(w, service.Unauthorized("Требуется доверенный webhook"))
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	var body struct {
		ChatID   int64  `json:"chat_id"`
		Operator string `json:"operator"`
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.ChatID <= 0 || len(body.Operator) > 64 || len(body.Password) < 12 || len(body.Password) > 256 {
		writeError(w, service.Unauthorized("Неверные данные входа"))
		return
	}
	if !s.limit(w, r, "operator-bind", 5, time.Minute, "Слишком много попыток. Попробуйте позже.") {
		return
	}
	if err := s.svc.BindOperatorChat(r.Context(), body.Operator, body.Password, body.ChatID); err != nil {
		s.writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
