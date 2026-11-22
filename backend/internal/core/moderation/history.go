package moderation

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/social"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

// Historical hide actions remain distinct when a restored item is hidden again.
const decisionsSQL = `
 SELECT 'action'::text AS source, r.id AS id, r.action AS kind, r.target_kind,
        r.target_id, CASE WHEN r.action='warn' THEN r.target_id ELSE ` + reportTargetAuthor + ` END AS owner_id,
        r.created_at, NULL::timestamptz AS expires_at,
        CASE WHEN EXISTS (SELECT 1 FROM moderation_appeals a WHERE a.action_id=r.id AND a.state='accepted' AND r.action='warn')
             THEN 'lifted'
             WHEN r.action='warn' OR r.created_at=coalesce(p.hidden_at,c.hidden_at,ap.hidden_at,ac.hidden_at)
             THEN 'active' ELSE 'ended' END AS status,
        coalesce(r.note,'') AS reason,
        coalesce(p.body_public,c.body_public,nullif(ap.title,''),ap.caption,ac.body,'') AS excerpt,
        coalesce(p.body_sealed,c.body_sealed) AS sealed, coalesce(p.key_id,c.key_id) AS key_id,
        CASE r.target_kind
          WHEN 'post' THEN EXISTS (SELECT 1 FROM social_attachments a WHERE a.post_id=p.id)
          WHEN 'comment' THEN EXISTS (SELECT 1 FROM social_attachments a WHERE a.comment_id=c.id)
          WHEN 'art_post' THEN EXISTS (SELECT 1 FROM art_media m WHERE m.post_id=ap.id)
          WHEN 'art_comment' THEN EXISTS (SELECT 1 FROM art_comment_media m WHERE m.comment_id=ac.id)
          ELSE false END AS attachment
 FROM social_moderation_actions r` + reportTargetJoins + `
 WHERE r.action IN ('hide','warn')
 UNION ALL
 SELECT 'restriction', id, kind, 'user', user_id, user_id, created_at, expires_at,
        CASE WHEN revoked_at IS NOT NULL THEN 'lifted'
             WHEN expires_at<=now() THEN 'expired' ELSE 'active' END,
        reason, '', NULL::bytea, NULL::text, false
 FROM user_restrictions`

type Decision struct {
	ID         string     `json:"id"`
	Source     string     `json:"source"`
	Kind       string     `json:"kind"`
	TargetKind string     `json:"target_kind"`
	TargetID   string     `json:"target_id"`
	CreatedAt  time.Time  `json:"created_at"`
	ExpiresAt  *time.Time `json:"expires_at,omitempty"`
	Status     string     `json:"status"`
	Reason     string     `json:"reason"`
	Excerpt    string     `json:"excerpt,omitempty"`
	Attachment bool       `json:"has_attachment,omitempty"`
	AppealID   *string    `json:"appeal_id,omitempty"`
}

type decisionCursor struct {
	at     *time.Time
	source string
	id     int64
}

func parseDecisionCursor(raw string) (decisionCursor, error) {
	if raw == "" {
		return decisionCursor{}, nil
	}
	parts := strings.Split(raw, "|")
	if len(parts) != 3 || (parts[1] != "action" && parts[1] != "restriction") {
		return decisionCursor{}, httpapi.BadRequest("invalid_cursor", "Некорректный курсор")
	}
	at, timeErr := time.Parse(time.RFC3339Nano, parts[0])
	id, idErr := strconv.ParseInt(parts[2], 10, 64)
	if idErr != nil || timeErr != nil || id <= 0 {
		return decisionCursor{}, httpapi.BadRequest("invalid_cursor", "Некорректный курсор")
	}
	return decisionCursor{&at, parts[1], id}, nil
}

func (s *Service) history(ctx context.Context, owner int64, section string, before decisionCursor) ([]Decision, string, error) {
	rows, err := s.pool.Query(ctx, `SELECT d.id,d.source,d.kind,d.target_kind,d.target_id,d.created_at,d.expires_at,
         d.status,d.reason,d.excerpt,d.sealed,d.key_id,d.attachment,a.id::text FROM (`+decisionsSQL+`) d
         LEFT JOIN moderation_appeals a ON a.appellant_id=d.owner_id AND
          ((d.source='action' AND a.action_id=d.id) OR (d.source='restriction' AND a.restriction_id=d.id))
         WHERE d.owner_id=$1
           AND CASE $2::text WHEN 'hidden' THEN d.kind='hide' AND d.status='active'
               WHEN 'ban' THEN d.kind='ban' AND d.status='active' ELSE d.kind<>'hide' END
           AND ($3::timestamptz IS NULL OR (d.created_at,d.source,d.id)<($3,$4::text,$5::bigint))
         ORDER BY d.created_at DESC,d.source DESC,d.id DESC LIMIT 21`, owner, section, before.at, before.source, before.id)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	items := make([]Decision, 0, 21)
	for rows.Next() {
		var d Decision
		var id, target int64
		var data []byte
		var key *string
		if err := rows.Scan(&id, &d.Source, &d.Kind, &d.TargetKind, &target, &d.CreatedAt, &d.ExpiresAt, &d.Status,
			&d.Reason, &d.Excerpt, &data, &key, &d.Attachment, &d.AppealID); err != nil {
			return nil, "", err
		}
		d.ID, d.TargetID = strconv.FormatInt(id, 10), strconv.FormatInt(target, 10)
		if key != nil && len(data) > 0 {
			aad := social.PostTextAAD(target, owner)
			if d.TargetKind == "comment" {
				aad = social.CommentTextAAD(target, owner)
			}
			d.Excerpt, err = s.content.OpenString(secure.Sealed{KeyID: *key, Ciphertext: data}, aad)
			if err != nil {
				return nil, "", err
			}
		}
		if runes := []rune(d.Excerpt); len(runes) > 240 {
			d.Excerpt = string(runes[:240]) + "…"
		}
		items = append(items, d)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	next := ""
	if len(items) > 20 {
		items = items[:20]
		last := items[len(items)-1]
		next = last.CreatedAt.Format(time.RFC3339Nano) + "|" + last.Source + "|" + last.ID
	}
	return items, next, nil
}

func (h *Handler) myHistory(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	section := r.URL.Query().Get("section")
	if section != "hidden" && section != "penalties" {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_section", "Выберите раздел модерации"))
		return
	}
	h.writeHistory(w, r, user.ID, section)
}

func (h *Handler) writeHistory(w http.ResponseWriter, r *http.Request, owner int64, section string) {
	before, err := parseDecisionCursor(r.URL.Query().Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	items, next, err := h.service.history(r.Context(), owner, section, before)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next": next})
}
