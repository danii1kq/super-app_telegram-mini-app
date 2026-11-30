package sruzen

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

type memoryState struct {
	Enabled  bool   `json:"enabled"`
	Summary  string `json:"summary,omitempty"`
	Draft    string `json:"draft,omitempty"`
	Revision int64  `json:"revision"`
}

type memoryUpdate struct {
	Action   string `json:"action"`
	Summary  string `json:"summary"`
	Revision int64  `json:"revision"`
}

func memoryAAD(ownerID int64, kind string) string {
	return "sruzen:memory:" + strconv.FormatInt(ownerID, 10) + ":" + kind
}

func (s *Service) memoryInTx(ctx context.Context, tx pgx.Tx, ownerID int64) (memoryState, error) {
	var state memoryState
	var summary, draft []byte
	var summaryKey, draftKey string
	err := tx.QueryRow(ctx, `SELECT enabled,revision,
		  CASE WHEN confirmed_at>now()-interval '90 days' THEN confirmed END,coalesce(confirmed_key_id,''),
		  proposed,coalesce(proposed_key_id,'') FROM user_memory WHERE user_id=$1`, ownerID).
		Scan(&state.Enabled, &state.Revision, &summary, &summaryKey, &draft, &draftKey)
	if errors.Is(err, pgx.ErrNoRows) {
		return state, nil
	}
	if err != nil || !state.Enabled {
		return state, err
	}
	if len(summary) > 0 {
		state.Summary, err = s.content.OpenString(secure.Sealed{Ciphertext: summary, KeyID: summaryKey}, memoryAAD(ownerID, "confirmed"))
		if err != nil {
			return memoryState{}, internalError()
		}
	}
	if len(draft) > 0 {
		state.Draft, err = s.content.OpenString(secure.Sealed{Ciphertext: draft, KeyID: draftKey}, memoryAAD(ownerID, "proposed"))
		if err != nil {
			return memoryState{}, internalError()
		}
	}
	return state, nil
}

func (s *Service) getMemory(ctx context.Context, ownerID int64) (memoryState, error) {
	var state memoryState
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		var err error
		state, err = s.memoryInTx(ctx, tx, ownerID)
		return err
	})
	return state, err
}

func (s *Service) updateMemory(ctx context.Context, ownerID int64, change memoryUpdate) (memoryState, error) {
	var state memoryState
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		switch change.Action {
		case "enable":
			_, err := tx.Exec(ctx, `INSERT INTO user_memory(user_id,enabled,last_message_id)
			  VALUES($1,true,coalesce((SELECT max(id) FROM chat_messages WHERE owner_id=$1),0))
			  ON CONFLICT(user_id) DO UPDATE SET enabled=true,updated_at=now() WHERE NOT user_memory.enabled`, ownerID)
			if err != nil {
				return err
			}
		case "disable":
			if _, err := tx.Exec(ctx, `DELETE FROM user_memory WHERE user_id=$1`, ownerID); err != nil {
				return err
			}
		case "approve", "reject":
			current, err := s.memoryInTx(ctx, tx, ownerID)
			if err != nil {
				return err
			}
			if !current.Enabled || current.Draft == "" || current.Revision != change.Revision {
				return &httpapi.Error{Status: 409, Code: "zen_memory_changed", Message: "Предложение памяти изменилось"}
			}
			if change.Action == "approve" {
				text := strings.TrimSpace(change.Summary)
				if text == "" {
					text = current.Draft
				}
				if !safeMemoryText(text) {
					return httpapi.BadRequest("zen_invalid_memory", "Сохраните только нейтральные предпочтения и темы")
				}
				sealed, err := s.content.SealString(text, memoryAAD(ownerID, "confirmed"))
				if err != nil {
					return internalError()
				}
				if _, err := tx.Exec(ctx, `UPDATE user_memory SET confirmed=$2,confirmed_key_id=$3,confirmed_at=now(),
				    source_session_ids=proposed_source_session_ids WHERE user_id=$1`, ownerID, sealed.Ciphertext, sealed.KeyID); err != nil {
					return err
				}
			}
			if _, err := tx.Exec(ctx, `UPDATE user_memory SET proposed=NULL,proposed_key_id=NULL,
			    proposed_source_session_ids='{}',revision=revision+1,updated_at=now() WHERE user_id=$1`, ownerID); err != nil {
				return err
			}
		default:
			return httpapi.BadRequest("zen_invalid_memory", "Некорректное действие")
		}
		var err error
		state, err = s.memoryInTx(ctx, tx, ownerID)
		return err
	})
	return state, err
}

func (s *Service) queueMemory(ctx context.Context, tx pgx.Tx, ownerID int64, message Message, language string) error {
	_, err := tx.Exec(ctx, `UPDATE user_memory m SET pending_message_id=$2,job_language=$3,retry_at=now()
	  WHERE m.user_id=$1 AND m.enabled AND m.pending_message_id=0 AND m.proposed IS NULL
	    AND (SELECT count(*) FROM (
	          SELECT c.id FROM chat_messages c JOIN sruzen_requests r ON r.id=c.request_id AND r.owner_id=c.owner_id
	          WHERE c.owner_id=m.user_id AND c.id>m.last_message_id AND c.role='user' AND NOT c.is_crisis
	            AND c.expires_at>now() AND r.state='complete' AND r.kind='generated' AND r.memory_eligible
	          ORDER BY c.id LIMIT 10
	        ) eligible)=10`, ownerID, message.ID, language)
	return err
}

type memoryJob struct {
	sequence int64
	revision int64
	language string
	prior    string
	evidence []string
	sources  []int64
}

func (s *Service) claimMemory(ctx context.Context, ownerID int64) (memoryJob, error) {
	var job memoryJob
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		var from int64
		err := tx.QueryRow(ctx, `UPDATE user_memory SET claimed_until=now()+interval '2 minutes'
		  WHERE user_id=$1 AND enabled AND pending_message_id>0 AND proposed IS NULL
		    AND (claimed_until IS NULL OR claimed_until<now()) AND (retry_at IS NULL OR retry_at<=now())
		  RETURNING pending_message_id,last_message_id,revision,job_language,source_session_ids`, ownerID).
			Scan(&job.sequence, &from, &job.revision, &job.language, &job.sources)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		current, err := s.memoryInTx(ctx, tx, ownerID)
		if err != nil {
			return err
		}
		job.prior = current.Summary
		if current.Summary == "" {
			job.sources = nil
		}
		rows, err := tx.Query(ctx, `SELECT c.id,c.session_id,c.ciphertext,c.key_id
		  FROM chat_messages c JOIN sruzen_requests r ON r.id=c.request_id AND r.owner_id=c.owner_id
		  JOIN chat_sessions s ON s.id=c.session_id AND s.user_id=c.owner_id
		  WHERE c.owner_id=$1 AND c.id>$2 AND c.id<=$3 AND c.role='user' AND NOT c.is_crisis
		    AND c.expires_at>now() AND s.updated_at>now()-interval '90 days'
		    AND r.state='complete' AND r.kind='generated' AND r.memory_eligible
		  ORDER BY c.id DESC LIMIT 10`, ownerID, from, job.sequence)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var id, sessionID int64
			var sealed secure.Sealed
			if err := rows.Scan(&id, &sessionID, &sealed.Ciphertext, &sealed.KeyID); err != nil {
				return err
			}
			text, err := s.content.OpenString(sealed, messageAAD(id, ownerID))
			if err != nil {
				return internalError()
			}
			if safeMemoryText(text) {
				job.evidence = append(job.evidence, text)
				if !containsSession(job.sources, sessionID) {
					job.sources = append(job.sources, sessionID)
				}
			}
		}
		return rows.Err()
	})
	return job, err
}

func containsSession(sessions []int64, id int64) bool {
	for _, session := range sessions {
		if session == id {
			return true
		}
	}
	return false
}

func (s *Service) saveMemoryJob(ctx context.Context, ownerID int64, job memoryJob, summary string, retry bool) error {
	return s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		if retry {
			_, err := tx.Exec(ctx, `UPDATE user_memory SET claimed_until=NULL,retry_at=now()+interval '10 minutes'
			  WHERE user_id=$1 AND enabled AND pending_message_id=$2 AND revision=$3`, ownerID, job.sequence, job.revision)
			return err
		}
		var sealed secure.Sealed
		if summary != "" && safeMemoryText(summary) {
			var err error
			sealed, err = s.content.SealString(summary, memoryAAD(ownerID, "proposed"))
			if err != nil {
				return internalError()
			}
		}
		_, err := tx.Exec(ctx, `UPDATE user_memory SET proposed=$4,proposed_key_id=nullif($5,''),
		  proposed_source_session_ids=coalesce($6::bigint[],'{}'),last_message_id=$2,
		  pending_message_id=0,claimed_until=NULL,retry_at=NULL,revision=revision+1,updated_at=now()
		  WHERE user_id=$1 AND enabled AND pending_message_id=$2 AND revision=$3`,
			ownerID, job.sequence, job.revision, sealed.Ciphertext, sealed.KeyID, job.sources)
		return err
	})
}

func (s *Service) processMemory(ctx context.Context, ownerID int64) {
	job, err := s.claimMemory(ctx, ownerID)
	if err != nil || job.sequence == 0 {
		return
	}
	callCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	key := "memory:" + strconv.FormatInt(job.sequence, 10)
	s.trackCancel(ownerID, key, cancel)
	defer func() { s.untrackCancel(ownerID, key); cancel() }()
	var current bool
	err = s.actorTx(callCtx, ownerID, func(tx pgx.Tx) error {
		if _, err := activeConsent(callCtx, tx, ownerID); err != nil {
			return err
		}
		return tx.QueryRow(callCtx, `SELECT EXISTS(SELECT 1 FROM user_memory WHERE user_id=$1
		    AND enabled AND pending_message_id=$2 AND revision=$3 AND claimed_until>now())`,
			ownerID, job.sequence, job.revision).Scan(&current)
	})
	if err != nil || !current {
		return
	}
	var summarizer MemorySummarizer = TestProvider{}
	if s.options.GenerationEnabled && s.options.ProviderApproved {
		var ok bool
		summarizer, ok = s.provider.(MemorySummarizer)
		if !ok {
			return
		}
	}
	summary, err := summarizer.Summarize(callCtx, job.language, job.evidence)
	if summary != "" && job.prior != "" && !strings.Contains(job.prior, summary) {
		merged := job.prior + " " + summary
		if safeMemoryText(merged) {
			summary = merged
		}
	} else if summary == job.prior || (summary != "" && strings.Contains(job.prior, summary)) {
		summary = ""
	}
	saveCtx, stop := context.WithTimeout(ctx, 3*time.Second)
	defer stop()
	_ = s.saveMemoryJob(saveCtx, ownerID, job, summary, err != nil)
}

func (s *Service) RunMemory(ctx context.Context) {
	if s.pool == nil || (!s.options.GenerationEnabled && !s.options.AdminPreview) {
		return
	}
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.scanMemory(ctx)
		}
	}
}

func (s *Service) scanMemory(ctx context.Context) {
	scanCtx, stop := context.WithTimeout(ctx, 3*time.Second)
	rows, err := s.pool.Query(scanCtx, `SELECT * FROM sruzen_due_memory_users()`)
	if err != nil {
		stop()
		return
	}
	users, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	stop()
	if err != nil {
		return
	}
	for _, id := range users {
		if ctx.Err() != nil {
			return
		}
		s.processMemory(ctx, id)
	}
}
