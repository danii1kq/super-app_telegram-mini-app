package moderation

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

// Report is one complaint about a post, a comment or a person.
type Report struct {
	ID         int64
	ReporterID int64
	TargetKind string
	TargetID   int64
	Reason     string
	State      string
	CreatedAt  time.Time
	// Filled when the report is resolved.
	ResolvedBy     *int64
	ResolvedAt     *time.Time
	ResolutionNote string
}

// validTargets is the set social_reports already allows.
var validTargets = map[string]bool{"post": true, "comment": true, "user": true, "message": true}

// validStates is the report lifecycle.
var validStates = map[string]bool{"open": true, "resolved": true, "rejected": true}

// CreateReport files a complaint. A repeat open report for the same object by
// the same person is a no-op, not an error: the queue must not fill with taps.
func (s *Service) CreateReport(ctx context.Context, reporterID int64, targetKind string, targetID int64, reason string) (Report, error) {
	if !validTargets[targetKind] {
		return Report{}, httpapi.Validation(map[string]string{"target_kind": "Некорректный объект"}, "Проверьте поля")
	}
	if len([]rune(reason)) < 3 || len([]rune(reason)) > 1000 {
		return Report{}, httpapi.Validation(map[string]string{"reason": "Опишите причину"}, "Проверьте поля")
	}
	if targetID <= 0 {
		return Report{}, httpapi.BadRequest("invalid_target", "Некорректный объект")
	}
	var report Report
	err := s.pool.QueryRow(ctx,
		`INSERT INTO social_reports (reporter_id, target_kind, target_id, reason)
		 VALUES ($1,$2,$3,$4)
		 ON CONFLICT (reporter_id, target_kind, target_id) WHERE state='open' DO NOTHING
		 RETURNING id, reporter_id, target_kind, target_id, reason, state, created_at`,
		reporterID, targetKind, targetID, reason,
	).Scan(&report.ID, &report.ReporterID, &report.TargetKind, &report.TargetID, &report.Reason, &report.State, &report.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		// Already open: return the existing one so the caller sees the same id.
		err = s.pool.QueryRow(ctx,
			`SELECT id, reporter_id, target_kind, target_id, reason, state, created_at
			   FROM social_reports
			  WHERE reporter_id=$1 AND target_kind=$2 AND target_id=$3 AND state='open'`,
			reporterID, targetKind, targetID,
		).Scan(&report.ID, &report.ReporterID, &report.TargetKind, &report.TargetID, &report.Reason, &report.State, &report.CreatedAt)
	}
	if err != nil {
		return Report{}, err
	}
	return report, nil
}

// Reports lists the queue in one state, newest first.
func (s *Service) Reports(ctx context.Context, state string, limit int) ([]Report, error) {
	if !validStates[state] {
		state = "open"
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx,
		`SELECT id, reporter_id, target_kind, target_id, reason, state, created_at,
		        resolved_by, resolved_at, coalesce(resolution_note,'')
		   FROM social_reports
		  WHERE state = $1
		  ORDER BY created_at DESC
		  LIMIT $2`, state, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Report, 0, limit)
	for rows.Next() {
		var item Report
		if err := rows.Scan(&item.ID, &item.ReporterID, &item.TargetKind, &item.TargetID, &item.Reason,
			&item.State, &item.CreatedAt, &item.ResolvedBy, &item.ResolvedAt, &item.ResolutionNote); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// ResolveReport closes a report as resolved or rejected and records who did it.
func (s *Service) ResolveReport(ctx context.Context, moderatorID, reportID int64, state, note string) error {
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
func (s *Service) HideTarget(ctx context.Context, moderatorID int64, kind string, targetID int64) error {
	return s.setHidden(ctx, moderatorID, kind, targetID, true)
}

// RestoreTarget brings hidden content back.
func (s *Service) RestoreTarget(ctx context.Context, moderatorID int64, kind string, targetID int64) error {
	return s.setHidden(ctx, moderatorID, kind, targetID, false)
}

func (s *Service) setHidden(ctx context.Context, moderatorID int64, kind string, targetID int64, hide bool) error {
	var query string
	switch kind {
	case "post":
		query = `UPDATE social_posts SET hidden_at = CASE WHEN $2 THEN now() ELSE NULL END,
		                hidden_by = CASE WHEN $2 THEN $3::bigint ELSE NULL END
		          WHERE id=$1 AND deleted_at IS NULL`
	case "comment":
		query = `UPDATE social_comments SET hidden_at = CASE WHEN $2 THEN now() ELSE NULL END,
		                hidden_by = CASE WHEN $2 THEN $3::bigint ELSE NULL END
		          WHERE id=$1 AND deleted_at IS NULL`
	default:
		return httpapi.Validation(map[string]string{"target_kind": "Допустимо: post, comment"}, "Проверьте поля")
	}
	tag, err := s.pool.Exec(ctx, query, targetID, hide, moderatorID)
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
	_, err = s.pool.Exec(ctx,
		`INSERT INTO social_moderation_actions (moderator_id, target_kind, target_id, action, note)
		 VALUES ($1,$2,$3,$4,$5)`, moderatorID, kind, targetID, action, "")
	return err
}

// Warn records a warning in the audit log and returns the author to notify.
func (s *Service) Warn(ctx context.Context, moderatorID, userID int64, note string) error {
	if _, err := s.pool.Exec(ctx,
		`INSERT INTO social_moderation_actions (moderator_id, target_kind, target_id, action, note)
		 VALUES ($1,'user',$2,'warn',$3)`, moderatorID, userID, note); err != nil {
		return err
	}
	return nil
}

// Restrict mutes or bans an account for a period. A zero duration is permanent.
func (s *Service) Restrict(ctx context.Context, issuerID, userID int64, kind, reason string, duration time.Duration) error {
	if kind != "mute" && kind != "ban" {
		return httpapi.Validation(map[string]string{"kind": "Допустимо: mute, ban"}, "Проверьте поля")
	}
	if len([]rune(reason)) < 3 {
		return httpapi.Validation(map[string]string{"reason": "Укажите причину"}, "Проверьте поля")
	}
	var expires *time.Time
	if duration > 0 {
		value := time.Now().Add(duration)
		expires = &value
	}
	_, err := s.pool.Exec(ctx,
		`INSERT INTO user_restrictions (user_id, kind, reason, issued_by, expires_at)
		 VALUES ($1,$2,$3,$4,$5)`, userID, kind, reason, issuerID, expires)
	return err
}

// Lift removes an active restriction of one kind.
func (s *Service) Lift(ctx context.Context, issuerID, userID int64, kind string) error {
	_, err := s.pool.Exec(ctx,
		`UPDATE user_restrictions SET revoked_at=now()
		  WHERE user_id=$1 AND kind=$2 AND revoked_at IS NULL`, userID, kind)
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
