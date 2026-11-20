package moderation

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/apps/art"
	"github.com/danii1kq/srunal/internal/core/social"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

type Report struct {
	ID, ReporterID, TargetID            int64
	TargetKind, Reason, State, Category string
	CreatedAt                           time.Time
	ResolvedBy                          *int64
	ResolvedAt                          *time.Time
	ResolutionNote                      string
	TargetUserID                        int64
	TargetName                          string
	TargetHidden                        bool
}

var validStates = map[string]bool{"open": true, "resolved": true, "rejected": true}
var reportCategories = map[string]bool{"spam": true, "harassment": true, "scam": true, "violence": true, "sexual": true, "privacy": true, "other": true}

const reportTargetJoins = `
 LEFT JOIN social_posts p ON r.target_kind='post' AND p.id=r.target_id AND p.deleted_at IS NULL
 LEFT JOIN social_comments c ON r.target_kind='comment' AND c.id=r.target_id AND c.deleted_at IS NULL
 LEFT JOIN art_posts ap ON r.target_kind='art_post' AND ap.id=r.target_id
 LEFT JOIN art_comments ac ON r.target_kind='art_comment' AND ac.id=r.target_id`

const reportTargetAuthor = `CASE r.target_kind WHEN 'post' THEN p.author_id WHEN 'comment' THEN c.author_id
 WHEN 'art_post' THEN ap.author_id WHEN 'art_comment' THEN ac.author_id WHEN 'user' THEN r.target_id
 WHEN 'art_profile' THEN r.target_id END`

func reportAAD(id, reporterID int64) string {
	return "social_report:" + strconv.FormatInt(id, 10) + ":reporter:" + strconv.FormatInt(reporterID, 10)
}

// Bind sanctions to the reported author; old clients must refresh instead of
// accidentally treating a post ID as an account ID.
func (s *Service) ReportAuthor(ctx context.Context, reportID string, userID int64) error {
	id, err := strconv.ParseInt(reportID, 10, 64)
	if err != nil || id <= 0 {
		return httpapi.BadRequest("report_required", "Обновите приложение и выберите жалобу")
	}
	var allowed bool
	err = s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM social_reports r`+reportTargetJoins+
		` WHERE r.id=$1 AND r.state='open' AND `+reportTargetAuthor+`=$2)`, id, userID).Scan(&allowed)
	if err != nil {
		return err
	}
	if !allowed {
		return httpapi.NotFound("Жалоба недоступна или относится к другому пользователю")
	}
	return nil
}

func (s *Service) CreateReport(ctx context.Context, reporterID int64, kind string, targetID int64, reason, category string) (Report, error) {
	if category == "" {
		category = "other"
	}
	if !reportCategories[category] {
		return Report{}, httpapi.BadRequest("invalid_category", "Выберите причину жалобы")
	}
	reason = strings.TrimSpace(reason)
	if reason == "" && category != "other" {
		reason = category
	}
	if len([]rune(reason)) < 3 || len([]rune(reason)) > 1000 {
		return Report{}, httpapi.Validation(map[string]string{"reason": "Введите от 3 до 1000 символов"}, "Проверьте описание")
	}
	if targetID <= 0 {
		return Report{}, httpapi.BadRequest("invalid_target", "Некорректный объект")
	}
	var query string
	switch kind {
	case "post":
		query = `SELECT p.author_id FROM social_posts p WHERE p.id=$2 AND ` + social.VisiblePostSQL
	case "comment":
		query = `SELECT c.author_id FROM social_comments c JOIN social_posts p ON p.id=c.post_id WHERE c.id=$2 AND ` + social.VisibleCommentSQL + ` AND ` + social.VisiblePostSQL
	case "user":
		query = `SELECT u.id FROM users u WHERE u.id=$2 AND u.status='active' AND NOT EXISTS (SELECT 1 FROM social_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$1))`
	case "art_profile":
		query = `SELECT u.id FROM users u WHERE u.id=$2 AND ` + art.VisibleUserSQL
	case "art_post":
		query = `SELECT p.author_id FROM art_posts p JOIN users u ON u.id=p.author_id WHERE p.id=$2 AND ` + art.VisiblePostSQL
	case "art_comment":
		query = `SELECT c.author_id FROM art_comments c JOIN users u ON u.id=c.author_id WHERE c.id=$2 AND ` + art.VisibleCommentSQL +
			` AND EXISTS (SELECT 1 FROM art_posts p JOIN users u ON u.id=p.author_id WHERE p.id=c.post_id AND ` + art.VisiblePostSQL + `)`
	default:
		return Report{}, httpapi.BadRequest("invalid_target", "Этот объект нельзя отправить на проверку")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Report{}, err
	}
	defer tx.Rollback(ctx)
	// Serializes one reporter across API instances, including quota checks.
	var activeID int64
	if err = tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 AND status='active' FOR UPDATE`, reporterID).Scan(&activeID); err != nil {
		return Report{}, err
	}
	var authorID int64
	if err = tx.QueryRow(ctx, query, reporterID, targetID).Scan(&authorID); errors.Is(err, pgx.ErrNoRows) {
		return Report{}, httpapi.NotFound("Объект недоступен")
	} else if err != nil {
		return Report{}, err
	}
	if authorID == reporterID {
		return Report{}, httpapi.BadRequest("self_report", "Нельзя пожаловаться на себя или свою публикацию")
	}
	result := Report{ReporterID: reporterID, TargetKind: kind, TargetID: targetID, Reason: reason, Category: category, State: "open"}
	err = tx.QueryRow(ctx, `SELECT id FROM social_reports WHERE reporter_id=$1 AND target_kind=$2 AND target_id=$3 AND state='open'`, reporterID, kind, targetID).Scan(&result.ID)
	if err == nil {
		return result, tx.Commit(ctx)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Report{}, err
	}
	var recent, daily int
	if err = tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE created_at>now()-interval '1 minute'),count(*) FROM social_reports WHERE reporter_id=$1 AND created_at>now()-interval '1 day'`, reporterID).Scan(&recent, &daily); err != nil {
		return Report{}, err
	}
	if recent >= 5 || daily >= 20 {
		return Report{}, &httpapi.Error{Status: http.StatusTooManyRequests, Code: "report_rate_limited", Message: "Слишком много жалоб. Попробуйте позже"}
	}
	if err = tx.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('social_reports','id'))`).Scan(&result.ID); err != nil {
		return Report{}, err
	}
	sealed, err := s.content.SealString(reason, reportAAD(result.ID, reporterID))
	if err != nil {
		return Report{}, err
	}
	err = tx.QueryRow(ctx, `INSERT INTO social_reports (id,reporter_id,target_kind,target_id,reason,category,reason_sealed,reason_key_id) OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4,'[encrypted]',$5,$6,$7) RETURNING created_at`, result.ID, reporterID, kind, targetID, category, sealed.Ciphertext, sealed.KeyID).Scan(&result.CreatedAt)
	if err != nil {
		return Report{}, err
	}
	return result, tx.Commit(ctx)
}

func (s *Service) Reports(ctx context.Context, state string, limit int, cursor int64) ([]Report, error) {
	if !validStates[state] {
		state = "open"
	}
	if limit <= 0 || limit > 100 {
		limit = 21
	}
	rows, err := s.pool.Query(ctx, `SELECT r.id,r.reporter_id,r.target_kind,r.target_id,r.reason,r.state,r.created_at,r.resolved_by,r.resolved_at,coalesce(r.resolution_note,''),r.category,r.reason_sealed,r.reason_key_id,coalesce(u.id,0),coalesce(nullif(a.settings->>'name',''),u.public_name,''),coalesce(p.hidden_at,c.hidden_at,ap.hidden_at,ac.hidden_at) IS NOT NULL
 FROM social_reports r`+reportTargetJoins+`
 LEFT JOIN users u ON u.id=`+reportTargetAuthor+`
 LEFT JOIN art_profiles a ON r.target_kind IN ('art_post','art_profile','art_comment') AND a.user_id=u.id
 WHERE r.state=$1 AND ($3::bigint=0 OR r.id<$3) ORDER BY r.id DESC LIMIT $2`, state, limit, cursor)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Report, 0, limit)
	for rows.Next() {
		var r Report
		var sealed []byte
		var key *string
		if err = rows.Scan(&r.ID, &r.ReporterID, &r.TargetKind, &r.TargetID, &r.Reason, &r.State, &r.CreatedAt, &r.ResolvedBy, &r.ResolvedAt, &r.ResolutionNote, &r.Category, &sealed, &key, &r.TargetUserID, &r.TargetName, &r.TargetHidden); err != nil {
			return nil, err
		}
		if key != nil {
			r.Reason, err = s.content.OpenString(secure.Sealed{KeyID: *key, Ciphertext: sealed}, reportAAD(r.ID, r.ReporterID))
			if err != nil {
				return nil, err
			}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// Backfills in small batches; ciphertext stays bound to the original reporter.
func (s *Service) EncryptLegacyReports(ctx context.Context) error {
	for {
		rows, err := s.pool.Query(ctx, `SELECT id,reporter_id,reason FROM social_reports WHERE reason_key_id IS NULL ORDER BY id LIMIT 100`)
		if err != nil {
			return err
		}
		var batch []Report
		for rows.Next() {
			var r Report
			if err = rows.Scan(&r.ID, &r.ReporterID, &r.Reason); err != nil {
				rows.Close()
				return err
			}
			batch = append(batch, r)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
		if len(batch) == 0 {
			return nil
		}
		for _, r := range batch {
			sealed, err := s.content.SealString(r.Reason, reportAAD(r.ID, r.ReporterID))
			if err != nil {
				return err
			}
			if _, err = s.pool.Exec(ctx, `UPDATE social_reports SET reason='[encrypted]',reason_sealed=$2,reason_key_id=$3 WHERE id=$1 AND reason_key_id IS NULL`, r.ID, sealed.Ciphertext, sealed.KeyID); err != nil {
				return err
			}
		}
	}
}
