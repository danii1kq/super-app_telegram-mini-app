package auth

import (
	"context"
	"net/http"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

const SRUNALRulesVersion = 1
const ArtRulesVersion = 1

type Rules struct {
	SruNal         int `json:"srunal"`
	Art            int `json:"art"`
	RequiredSruNal int `json:"required_srunal"`
	RequiredArt    int `json:"required_art"`
}

func requiredRules() Rules {
	return Rules{RequiredSruNal: SRUNALRulesVersion, RequiredArt: ArtRulesVersion}
}

// EnforceRules enables the deployment's rules gate on the assembled API.
func (s *Service) EnforceRules() { s.enforceRules = true }

func (s *Service) rulesFor(ctx context.Context, userID int64) (Rules, error) {
	if !s.enforceRules {
		return Rules{}, nil
	}
	out := requiredRules()
	err := s.pool.QueryRow(ctx, `SELECT coalesce(s.srunal_rules_version,0), coalesce(s.art_rules_version,0)
		FROM users u LEFT JOIN user_settings s ON s.user_id=u.id WHERE u.id=$1`, userID).Scan(&out.SruNal, &out.Art)
	return out, err
}

func rulesError(scope string) *httpapi.Error {
	return &httpapi.Error{Status: http.StatusForbidden, Code: "rules_required", Message: "Откройте актуальную версию и ознакомьтесь с правилами", Fields: map[string]string{"scope": scope}}
}

func CheckArtRules(user User) error {
	if user.Rules.Art < user.Rules.RequiredArt {
		return rulesError("art")
	}
	return nil
}

func (h *Handler) acceptRules(w http.ResponseWriter, r *http.Request) {
	user, _ := UserFrom(r.Context())
	var input struct {
		Version int `json:"version"`
	}
	if err := httpapi.DecodeJSON(w, r, &input, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var srunal, art int
	switch r.PathValue("scope") {
	case "srunal":
		srunal = SRUNALRulesVersion
	case "art":
		if user.Rules.SruNal < user.Rules.RequiredSruNal {
			httpapi.WriteError(w, rulesError("srunal"))
			return
		}
		art = ArtRulesVersion
	default:
		httpapi.WriteError(w, httpapi.NotFound("Правила не найдены"))
		return
	}
	if input.Version != srunal+art {
		httpapi.WriteError(w, httpapi.Conflict("rules_version_changed", "Версия правил изменилась, откройте приложение заново"))
		return
	}
	out := requiredRules()
	err := h.service.pool.QueryRow(r.Context(), `INSERT INTO user_settings (user_id,srunal_rules_version,art_rules_version)
		VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE
		SET srunal_rules_version=greatest(user_settings.srunal_rules_version,excluded.srunal_rules_version),
		    art_rules_version=greatest(user_settings.art_rules_version,excluded.art_rules_version)
		RETURNING srunal_rules_version,art_rules_version`, user.ID, srunal, art).Scan(&out.SruNal, &out.Art)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, out)
}
