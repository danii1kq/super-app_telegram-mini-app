package moderation

import (
	"net/http"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func (h *Handler) RegisterBlocked(mux *http.ServeMux, telegram *auth.Handler) {
	mux.Handle("POST /api/v1/auth/telegram/moderation/{section}", telegram.TelegramLimited(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		var body struct {
			InitData string      `json:"init_data"`
			Appeal   appealInput `json:"appeal"`
		}
		if err := httpapi.DecodeJSON(w, r, &body, 72<<10); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		owner, err := telegram.BlockedTelegramUser(r.Context(), body.InitData)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		switch r.PathValue("section") {
		case "ban":
			h.writeHistory(w, r, owner, "ban")
		case "appeals":
			h.writeAppeals(w, r, owner, RoleUser, true)
		case "submit":
			h.writeSubmittedAppeal(w, r, owner, body.Appeal, true)
		default:
			httpapi.WriteError(w, httpapi.NotFound("Раздел не найден"))
		}
	}))
}
