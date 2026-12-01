package moderation

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/jackc/pgx/v5"
)

type sruzenAccess struct {
	Allowed bool `json:"sruzen_access"`
	Granted bool `json:"sruzen_access_granted"`
}

func (h *Handler) setSruZenAccess(w http.ResponseWriter, r *http.Request) {
	admin, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")

	targetID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || targetID <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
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
		httpapi.WriteError(w, httpapi.BadRequest("invalid_sruzen_access", "Укажите действие с доступом"))
		return
	}

	access, err := h.service.setSruZenAccess(r.Context(), admin.ID, targetID, *body.Enabled)
	if err != nil {
		var expected *httpapi.Error
		if errors.As(err, &expected) {
			httpapi.WriteError(w, expected)
		} else {
			httpapi.WriteError(w, httpapi.Internal(err))
		}
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, access)
}

func (s *Service) setSruZenAccess(ctx context.Context, adminID, targetID int64, enabled bool) (sruzenAccess, error) {
	var access sruzenAccess
	var revoked bool
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := postgres.LockSruZenOwner(ctx, tx, targetID); err != nil {
			return err
		}
		var role, status string
		err := tx.QueryRow(ctx, `SELECT role, status, sruzen_access FROM users
		  WHERE id=$1 AND status<>'deleted' FOR UPDATE`, targetID).Scan(&role, &status, &access.Granted)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Пользователь не найден")
		}
		if err != nil {
			return err
		}
		if role == string(RoleAdmin) {
			return httpapi.Conflict("sruzen_admin_access", "Доступ администратора определяется его ролью")
		}
		if enabled && status != "active" {
			return httpapi.Conflict("sruzen_user_inactive", "Доступ доступен для активных аккаунтов")
		}
		access.Allowed = status == "active" && enabled
		if access.Granted == enabled {
			return nil
		}

		if _, err := tx.Exec(ctx, `UPDATE users SET sruzen_access=$2, updated_at=now() WHERE id=$1`, targetID, enabled); err != nil {
			return err
		}
		action := "sruzen_access_granted"
		if !enabled {
			action = "sruzen_access_revoked"
			if _, err := tx.Exec(ctx, `UPDATE sruzen_requests SET state='cancelled', error_code='zen_access_required',
			  updated_at=now(), expires_at=least(expires_at,now())
			  WHERE owner_id=$1 AND state='active'`, targetID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE user_memory SET pending_message_id=0, claimed_until=NULL, retry_at=NULL,
			  revision=revision+1, updated_at=now()
			  WHERE user_id=$1 AND (pending_message_id<>0 OR claimed_until IS NOT NULL OR retry_at IS NOT NULL)`, targetID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO social_moderation_actions(moderator_id,target_kind,target_id,action)
		  VALUES($1,'user',$2,$3)`, adminID, targetID, action); err != nil {
			return err
		}
		access.Granted = enabled
		revoked = !enabled
		return nil
	})
	if err == nil && revoked && s.sruzenAccessRevoked != nil {
		s.sruzenAccessRevoked(targetID)
	}
	return access, err
}
