package moderation

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

type Appeal struct {
	ID         string     `json:"id"`
	DecisionID string     `json:"decision_id"`
	Source     string     `json:"source"`
	Kind       string     `json:"kind"`
	TargetKind string     `json:"target_kind,omitempty"`
	TargetID   string     `json:"target_id,omitempty"`
	OwnerID    string     `json:"owner_id,omitempty"`
	State      string     `json:"state"`
	Body       string     `json:"body"`
	Reply      string     `json:"reply,omitempty"`
	Reason     string     `json:"reason,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
	ResolvedAt *time.Time `json:"resolved_at,omitempty"`
}

type appealInput struct {
	Source     string `json:"source"`
	DecisionID string `json:"decision_id"`
	Body       string `json:"body"`
}

const appealDecisionJoin = ` LEFT JOIN (` + decisionsSQL + `) d
	ON (d.source='action' AND d.id=a.action_id) OR (d.source='restriction' AND d.id=a.restriction_id)`

func appealAAD(id, owner int64, field string) string {
	return fmt.Sprintf("moderation_appeal:%d:author:%d:%s", id, owner, field)
}

func (s *Service) submitAppeal(ctx context.Context, owner int64, body appealInput, banOnly bool) (string, error) {
	decisionID, err := strconv.ParseInt(body.DecisionID, 10, 64)
	body.Body = strings.TrimSpace(body.Body)
	if err != nil || decisionID <= 0 || (body.Source != "action" && body.Source != "restriction") {
		return "", httpapi.BadRequest("invalid_decision", "Выберите решение модератора")
	}
	if len([]rune(body.Body)) < 1 || len([]rune(body.Body)) > 1000 {
		return "", httpapi.BadRequest("invalid_appeal", "Введите объяснение до 1000 символов")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var kind, state string
	err = tx.QueryRow(ctx, `SELECT kind,status FROM (`+decisionsSQL+`) d WHERE source=$1 AND id=$2 AND owner_id=$3`,
		body.Source, decisionID, owner).Scan(&kind, &state)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && banOnly && kind != "ban") {
		return "", httpapi.NotFound("Решение недоступно")
	}
	if err != nil {
		return "", err
	}
	var id int64
	existing := func() error {
		return tx.QueryRow(ctx, `SELECT id FROM moderation_appeals WHERE appellant_id=$1
		 AND (($2='action' AND action_id=$3) OR ($2='restriction' AND restriction_id=$3))`, owner, body.Source, decisionID).Scan(&id)
	}
	if err = existing(); err == nil {
		return strconv.FormatInt(id, 10), tx.Commit(ctx)
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	if state != "active" {
		return "", httpapi.Conflict("decision_changed", "Решение уже изменилось")
	}
	if err = tx.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('moderation_appeals','id'))`).Scan(&id); err != nil {
		return "", err
	}
	sealed, err := s.content.SealString(body.Body, appealAAD(id, owner, "body"))
	if err != nil {
		return "", err
	}
	result, err := tx.Exec(ctx, `INSERT INTO moderation_appeals (id,appellant_id,action_id,restriction_id,body_sealed,body_key_id)
	 OVERRIDING SYSTEM VALUE VALUES ($1,$2,CASE WHEN $3='action' THEN $4::bigint END,
	  CASE WHEN $3='restriction' THEN $4::bigint END,$5,$6) ON CONFLICT DO NOTHING`,
		id, owner, body.Source, decisionID, sealed.Ciphertext, sealed.KeyID)
	if err != nil {
		return "", err
	}
	if result.RowsAffected() == 0 {
		if err := existing(); err != nil {
			return "", err
		}
	}
	return strconv.FormatInt(id, 10), tx.Commit(ctx)
}

func (s *Service) appeals(ctx context.Context, owner int64, role Role, banOnly, closed bool, before, target int64) ([]Appeal, string, error) {
	rows, err := s.pool.Query(ctx, `WITH items AS (
	 SELECT a.id,a.appellant_id,coalesce(a.action_id,a.restriction_id) AS decision_id,
	        CASE WHEN a.action_id IS NULL THEN 'restriction' ELSE 'action' END AS source,
	        d.kind,d.target_kind,d.target_id,d.reason,
	        CASE WHEN a.state='pending' AND (d.status IS DISTINCT FROM 'active' OR d.owner_id IS NULL)
	             THEN 'superseded' ELSE a.state END AS state,
	        a.created_at,a.resolved_at,a.body_sealed,a.body_key_id,a.reply_sealed,a.reply_key_id
	 FROM moderation_appeals a`+appealDecisionJoin+`
	 WHERE ($1::bigint=0 OR a.appellant_id=$1) AND ($2 OR d.kind<>'ban')
	   AND (NOT $3 OR d.kind='ban') AND ($4::bigint=0 OR a.id<$4) AND ($6::bigint=0 OR a.id=$6))
	 SELECT id,appellant_id,decision_id,source,kind,target_kind,target_id,reason,state,created_at,resolved_at,
	        body_sealed,body_key_id,reply_sealed,reply_key_id
	 FROM items WHERE $1<>0 OR (state<>'pending')=$5 ORDER BY id DESC LIMIT 21`,
		owner, owner != 0 || role.AtLeast(RoleAdmin), banOnly, before, closed, target)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	items := make([]Appeal, 0, 21)
	for rows.Next() {
		var a Appeal
		var id, appellant, decision, target int64
		var body, reply secure.Sealed
		var replyKey *string
		if err := rows.Scan(&id, &appellant, &decision, &a.Source, &a.Kind, &a.TargetKind, &target, &a.Reason,
			&a.State, &a.CreatedAt, &a.ResolvedAt, &body.Ciphertext, &body.KeyID, &reply.Ciphertext, &replyKey); err != nil {
			return nil, "", err
		}
		a.ID, a.DecisionID, a.TargetID = strconv.FormatInt(id, 10), strconv.FormatInt(decision, 10), strconv.FormatInt(target, 10)
		if owner == 0 {
			a.OwnerID = strconv.FormatInt(appellant, 10)
		}
		a.Body, err = s.content.OpenString(body, appealAAD(id, appellant, "body"))
		if err != nil {
			return nil, "", err
		}
		if replyKey != nil {
			reply.KeyID = *replyKey
			a.Reply, err = s.content.OpenString(reply, appealAAD(id, appellant, "reply"))
			if err != nil {
				return nil, "", err
			}
		}
		items = append(items, a)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	next := ""
	if len(items) > 20 {
		items = items[:20]
		next = items[len(items)-1].ID
	}
	return items, next, nil
}

func (s *Service) resolveAppeal(ctx context.Context, reviewer, id int64, role Role, accept bool, reply string) error {
	reply = strings.TrimSpace(reply)
	if len([]rune(reply)) < 1 || len([]rune(reply)) > 1000 {
		return httpapi.BadRequest("invalid_reply", "Введите пояснение до 1000 символов")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var owner, decisionID, target int64
	var source, kind, targetKind, state string
	err = tx.QueryRow(ctx, `SELECT a.appellant_id,d.id,d.source,d.kind,d.target_kind,d.target_id,a.state
		FROM moderation_appeals a`+appealDecisionJoin+` WHERE a.id=$1 FOR UPDATE OF a`, id).
		Scan(&owner, &decisionID, &source, &kind, &targetKind, &target, &state)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && kind == "ban" && !role.AtLeast(RoleAdmin)) {
		return httpapi.NotFound("Апелляция недоступна")
	}
	if err != nil {
		return err
	}
	if owner == reviewer {
		return httpapi.Forbidden("Свою апелляцию должен рассмотреть другой модератор")
	}
	if state != "pending" {
		return nil
	}
	state = "rejected"
	current, err := lockAppealedDecision(ctx, tx, owner, decisionID, target, source, kind, targetKind)
	if err != nil {
		return err
	}
	if !current {
		state = "superseded"
	} else if accept {
		state = "accepted"
		if kind == "hide" {
			if err = changeHidden(ctx, tx, reviewer, targetKind, target, false, ""); err != nil {
				return err
			}
		} else if source == "restriction" {
			if err = liftRestriction(ctx, tx, owner, kind, decisionID); err != nil {
				return err
			}
		}
	}
	sealed, err := s.content.SealString(reply, appealAAD(id, owner, "reply"))
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE moderation_appeals SET state=$2, reviewer_id=$3, resolved_at=now(),
	 reply_sealed=$4,reply_key_id=$5 WHERE id=$1`, id, state, reviewer, sealed.Ciphertext, sealed.KeyID)
	if err != nil {
		return err
	}
	if err := activity.Record(ctx, tx, s.delivery, owner, activity.AppealDecision, id, 0); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func lockAppealedDecision(ctx context.Context, tx pgx.Tx, owner, decisionID, target int64, source, kind, targetKind string) (bool, error) {
	var held int64
	if kind == "hide" {
		tables := map[string]string{"post": "social_posts", "comment": "social_comments", "art_post": "art_posts", "art_comment": "art_comments"}
		table := tables[targetKind]
		if table == "" {
			return false, nil
		}
		err := tx.QueryRow(ctx, `SELECT id FROM `+table+` WHERE id=$1 FOR UPDATE`, target).Scan(&held)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
	}
	if source == "restriction" {
		if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, owner).Scan(&held); err != nil {
			return false, err
		}
	}
	var current bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT FROM (`+decisionsSQL+`) d
	 WHERE source=$1 AND id=$2 AND owner_id=$3 AND status='active')`, source, decisionID, owner).Scan(&current)
	return current, err
}

func (h *Handler) myAppeals(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	h.writeAppeals(w, r, user.ID, RoleUser, false)
}

func (h *Handler) modAppeals(w http.ResponseWriter, r *http.Request) {
	role, _ := RoleFrom(r.Context())
	h.writeAppeals(w, r, 0, role, false)
}

func (h *Handler) writeAppeals(w http.ResponseWriter, r *http.Request, owner int64, role Role, banOnly bool) {
	var before int64
	if raw := r.URL.Query().Get("before"); raw != "" {
		var err error
		before, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || before <= 0 {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_cursor", "Некорректный курсор"))
			return
		}
	}
	var target int64
	if raw := r.URL.Query().Get("appeal_id"); owner != 0 && raw != "" {
		var err error
		target, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || target <= 0 {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректная апелляция"))
			return
		}
	}
	items, next, err := h.service.appeals(r.Context(), owner, role, banOnly, r.URL.Query().Get("closed") == "1", before, target)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next": next})
}

func (h *Handler) createAppeal(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	var body appealInput
	if err := httpapi.DecodeJSON(w, r, &body, 8<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	h.writeSubmittedAppeal(w, r, user.ID, body, false)
}

func (h *Handler) writeSubmittedAppeal(w http.ResponseWriter, r *http.Request, owner int64, body appealInput, banOnly bool) {
	id, err := h.service.submitAppeal(r.Context(), owner, body, banOnly)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]string{"id": id})
}

func (h *Handler) reviewAppeal(w http.ResponseWriter, r *http.Request) {
	reviewer, _ := auth.UserFrom(r.Context())
	role, _ := RoleFrom(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректная апелляция"))
		return
	}
	var body struct {
		State string `json:"state"`
		Reply string `json:"reply"`
	}
	if err := httpapi.DecodeJSON(w, r, &body, 8<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if body.State != "accepted" && body.State != "rejected" {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_state", "Выберите решение"))
		return
	}
	if err := h.service.resolveAppeal(r.Context(), reviewer.ID, id, role, body.State == "accepted", body.Reply); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
