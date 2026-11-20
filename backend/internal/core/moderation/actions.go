package moderation

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

// ResolveReport closes a report as resolved or rejected and records who did it.
func (s *Service) ResolveReport(ctx context.Context, moderatorID, reportID int64, state, note string) error {
	note = strings.TrimSpace(note)
	if len([]rune(note)) > 1000 {
		return httpapi.BadRequest("invalid_note", "Не более 1000 символов")
	}
	if state != "resolved" && state != "rejected" {
		return httpapi.Validation(map[string]string{"state": "Допустимо: resolved, rejected"}, "Проверьте поля")
	}
	tag, err := s.pool.Exec(ctx,
		`UPDATE social_reports
		    SET state=$2, resolved_by=$3, resolved_at=now(), resolution_note=$4
		  WHERE id=$1 AND state='open'`, reportID, state, moderatorID, note)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return httpapi.NotFound("Жалоба не найдена")
	}
	return nil
}

// HideTarget hides a post or a comment and writes the audit row.
func (s *Service) HideTarget(ctx context.Context, moderatorID int64, kind string, targetID int64, reason string) error {
	reason = strings.TrimSpace(reason)
	if len([]rune(reason)) > 1000 {
		return httpapi.BadRequest("invalid_reason", "Укажите причину до 1000 символов")
	}
	return s.setHidden(ctx, moderatorID, kind, targetID, true, reason)
}

// RestoreTarget brings hidden content back.
func (s *Service) RestoreTarget(ctx context.Context, moderatorID int64, kind string, targetID int64) error {
	return s.setHidden(ctx, moderatorID, kind, targetID, false, "")
}

func (s *Service) setHidden(ctx context.Context, moderatorID int64, kind string, targetID int64, hide bool, reason string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := changeHidden(ctx, tx, moderatorID, kind, targetID, hide, reason); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func changeHidden(ctx context.Context, tx pgx.Tx, moderatorID int64, kind string, targetID int64, hide bool, reason string) error {
	var query string
	switch kind {
	case "post":
		query = `UPDATE social_posts SET hidden_at = CASE WHEN $2 THEN now() ELSE NULL END,
		                hidden_by = CASE WHEN $2 THEN $3::bigint ELSE NULL END
		          WHERE id=$1 AND deleted_at IS NULL AND (hidden_at IS NULL)=$2`
	case "comment":
		query = `UPDATE social_comments SET hidden_at = CASE WHEN $2 THEN now() ELSE NULL END,
		                hidden_by = CASE WHEN $2 THEN $3::bigint ELSE NULL END
		          WHERE id=$1 AND deleted_at IS NULL AND (hidden_at IS NULL)=$2`
	case "art_post":
		query = `UPDATE art_posts SET hidden_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1 AND (hidden_at IS NULL)=$2`
	case "art_comment":
		query = `UPDATE art_comments SET hidden_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1 AND (hidden_at IS NULL)=$2`
	default:
		return httpapi.BadRequest("invalid_target", "Выберите публикацию или комментарий")
	}
	args := []any{targetID, hide}
	if kind == "post" || kind == "comment" {
		args = append(args, moderatorID)
	}
	tag, err := tx.Exec(ctx, query, args...)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return httpapi.NotFound("Объект не найден")
	}
	action := "hide"
	if !hide {
		action = "restore"
	}
	_, err = tx.Exec(ctx,
		`INSERT INTO social_moderation_actions (moderator_id, target_kind, target_id, action, note)
		 VALUES ($1,$2,$3,$4,$5)`, moderatorID, kind, targetID, action, reason)
	return err
}

// Warn records a warning in the audit log and returns the author to notify.
func (s *Service) Warn(ctx context.Context, moderatorID, userID int64, note string) error {
	note = strings.TrimSpace(note)
	if len([]rune(note)) < 3 || len([]rune(note)) > 1000 {
		return httpapi.BadRequest("invalid_note", "Введите от 3 до 1000 символов")
	}
	if err := s.guardTarget(ctx, moderatorID, userID, RoleModerator); err != nil {
		return err
	}
	if _, err := s.pool.Exec(ctx,
		`INSERT INTO social_moderation_actions (moderator_id, target_kind, target_id, action, note)
		 VALUES ($1,'user',$2,'warn',$3)`, moderatorID, userID, note); err != nil {
		return err
	}
	return nil
}

// Restrict mutes or bans an account for a period. A zero duration is permanent.
func (s *Service) Restrict(ctx context.Context, issuerID, userID int64, kind, reason string, duration time.Duration) error {
	reason = strings.TrimSpace(reason)
	if kind != "mute" && kind != "ban" {
		return httpapi.Validation(map[string]string{"kind": "Допустимо: mute, ban"}, "Проверьте поля")
	}
	if len([]rune(reason)) < 3 || len([]rune(reason)) > 1000 || duration < 0 {
		return httpapi.Validation(map[string]string{"reason": "Укажите причину"}, "Проверьте поля")
	}
	minimum := RoleModerator
	if kind == "ban" {
		minimum = RoleAdmin
	}
	if err := s.guardTarget(ctx, issuerID, userID, minimum); err != nil {
		return err
	}
	var expires *time.Time
	if duration > 0 {
		value := time.Now().Add(duration)
		expires = &value
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var held int64
	err = tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 AND status='active' FOR UPDATE`, userID).Scan(&held)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpapi.NotFound("Пользователь не найден")
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx,
		`INSERT INTO user_restrictions (user_id, kind, reason, issued_by, expires_at)
		 VALUES ($1,$2,$3,$4,$5)`, userID, kind, reason, issuerID, expires)
	if err != nil {
		return err
	}
	if kind == "ban" {
		if _, err := tx.Exec(ctx, `UPDATE users SET status='blocked',updated_at=now() WHERE id=$1`, userID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id=$1`, userID); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// A moderator cannot sanction a peer, an admin, or their own account.
func (s *Service) guardTarget(ctx context.Context, issuerID, targetID int64, minimum Role) error {
	if issuerID == targetID || targetID <= 0 {
		return httpapi.BadRequest("invalid_user", "Некорректный пользователь")
	}
	var issuer, target Role
	err := s.pool.QueryRow(ctx, `SELECT a.role,t.role FROM users a JOIN users t ON t.id=$2 WHERE a.id=$1 AND a.status='active' AND t.status='active'`, issuerID, targetID).Scan(&issuer, &target)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpapi.NotFound("Пользователь не найден")
	}
	if err != nil {
		return err
	}
	if !issuer.AtLeast(minimum) || rank(issuer) <= rank(target) {
		return httpapi.Forbidden("Недостаточно прав для этого действия")
	}
	return nil
}

// Lift removes an active restriction of one kind.
func (s *Service) Lift(ctx context.Context, userID int64, kind string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var held int64
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 AND status<>'deleted' FOR UPDATE`, userID).Scan(&held); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Пользователь не найден")
		}
		return err
	}
	if err := liftRestriction(ctx, tx, userID, kind, 0); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func liftRestriction(ctx context.Context, tx pgx.Tx, userID int64, kind string, id int64) error {
	_, err := tx.Exec(ctx, `UPDATE user_restrictions SET revoked_at=now()
	 WHERE user_id=$1 AND kind=$2 AND revoked_at IS NULL AND ($3::bigint=0 OR id=$3)`, userID, kind, id)
	if err != nil || kind != "ban" {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE users SET status='active',updated_at=now() WHERE id=$1 AND status='blocked'
	 AND NOT EXISTS (SELECT 1 FROM user_restrictions WHERE user_id=$1 AND kind='ban' AND revoked_at IS NULL
	  AND (expires_at IS NULL OR expires_at>now()))`, userID)
	return err
}

// SetRole changes a role. Only an admin reaches this handler.
func (s *Service) SetRole(ctx context.Context, userID int64, role Role) error {
	if role != RoleUser && role != RoleModerator && role != RoleAdmin {
		return httpapi.Validation(map[string]string{"role": "Допустимо: user, moderator, admin"}, "Проверьте поля")
	}
	tag, err := s.pool.Exec(ctx, `UPDATE users SET role=$2, updated_at=now() WHERE id=$1`, userID, string(role))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return httpapi.NotFound("Пользователь не найден")
	}
	return nil
}

// Muted reports whether an account is currently muted.
func (s *Service) Muted(ctx context.Context, userID int64) (bool, error) {
	var muted bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM user_restrictions
		                 WHERE user_id=$1 AND kind='mute' AND revoked_at IS NULL
		                   AND (expires_at IS NULL OR expires_at > now()))`, userID).Scan(&muted)
	return muted, err
}
