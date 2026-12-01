package sruzen

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

const pageSize = 40

type chatSession struct {
	ID        int64     `json:"id,string"`
	Title     string    `json:"title"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func (s *Service) actorTx(ctx context.Context, ownerID int64, fn func(pgx.Tx) error) error {
	if s.pool == nil {
		return internalError()
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('sruzen.user_id',$1,true)", strconv.FormatInt(ownerID, 10)); err != nil {
			return err
		}
		return fn(tx)
	})
}

func lockChatOwner(ctx context.Context, tx pgx.Tx, ownerID int64) error {
	return postgres.LockSruZenOwner(ctx, tx, ownerID)
}

func requireAccess(ctx context.Context, tx pgx.Tx) error {
	var allowed bool
	err := tx.QueryRow(ctx, `SELECT sruzen_has_access()`).Scan(&allowed)
	if err == nil && !allowed {
		return ErrAccessRequired
	}
	return err
}

func activeConsent(ctx context.Context, tx pgx.Tx, ownerID int64) (int, error) {
	if err := requireAccess(ctx, tx); err != nil {
		return 0, err
	}
	var version int
	err := tx.QueryRow(ctx, `SELECT version FROM sruzen_consents
	  WHERE user_id=$1 AND revoked_at IS NULL AND version >= $2`, ownerID, RequiredConsentVersion).Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrConsentRequired
	}
	return version, err
}

func activeSession(ctx context.Context, tx pgx.Tx, ownerID, sessionID int64) (bool, error) {
	var legacy bool
	err := tx.QueryRow(ctx, `SELECT legacy FROM chat_sessions
	   WHERE id=$1 AND user_id=$2 AND updated_at>now()-interval '90 days'`, sessionID, ownerID).Scan(&legacy)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, httpapi.NotFound("Чат SruZen не найден")
	}
	return legacy, err
}

func (s *Service) sessions(ctx context.Context, ownerID int64, before string) ([]chatSession, string, error) {
	out := make([]chatSession, 0, pageSize)
	var stamp *time.Time
	var cursorID int64
	if before != "" {
		ts, id, ok := strings.Cut(before, "|")
		t, err := time.Parse(time.RFC3339Nano, ts)
		cursorID, _ = strconv.ParseInt(id, 10, 64)
		if !ok || err != nil || cursorID < 1 {
			return nil, "", invalidChatCursor()
		}
		stamp = &t
	}
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id,title,created_at,updated_at FROM chat_sessions
		  WHERE user_id=$1 AND updated_at>now()-interval '90 days'
		    AND ($2::timestamptz IS NULL OR (updated_at,id)<($2,$3))
		  ORDER BY updated_at DESC,id DESC LIMIT $4`, ownerID, stamp, cursorID, pageSize+1)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item chatSession
			if err := rows.Scan(&item.ID, &item.Title, &item.CreatedAt, &item.UpdatedAt); err != nil {
				return err
			}
			out = append(out, item)
		}
		return rows.Err()
	})
	if err != nil || len(out) <= pageSize {
		return out, "", err
	}
	last := out[pageSize-1]
	return out[:pageSize], last.UpdatedAt.UTC().Format(time.RFC3339Nano) + "|" + strconv.FormatInt(last.ID, 10), nil
}

func (s *Service) createSession(ctx context.Context, ownerID int64, title string) (chatSession, error) {
	var session chatSession
	title = strings.TrimSpace(title)
	if utf8.RuneCountInString(title) > 80 || strings.ContainsFunc(title, unicode.IsControl) {
		return session, httpapi.BadRequest("zen_invalid_title", "Проверьте название чата")
	}
	if title == "" {
		title = "Новый чат"
	}
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `INSERT INTO chat_sessions(user_id,title)
		  VALUES($1,$2) RETURNING id,title,created_at,updated_at`, ownerID, title).
			Scan(&session.ID, &session.Title, &session.CreatedAt, &session.UpdatedAt)
	})
	return session, err
}

func (s *Service) deleteSession(ctx context.Context, ownerID, sessionID int64) error {
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if err := requireAccess(ctx, tx); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM chat_sessions WHERE id=$1 AND user_id=$2`, sessionID, ownerID)
		if err == nil && tag.RowsAffected() == 0 {
			return httpapi.NotFound("Чат SruZen не найден")
		}
		return err
	})
	if err == nil {
		s.cancelAccount(ownerID)
	}
	return err
}

func (s *Service) sessionHistory(ctx context.Context, ownerID, sessionID, before int64) ([]Message, int64, error) {
	var messages []Message
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		if _, err := activeSession(ctx, tx, ownerID, sessionID); err != nil {
			return err
		}
		var err error
		messages, err = s.readMessages(ctx, tx, `SELECT m.id,m.owner_id,m.role,m.ciphertext,m.key_id,m.created_at,
		       least(m.expires_at,c.updated_at+interval '90 days'),m.is_crisis
		    FROM chat_messages m
		    JOIN chat_sessions c ON c.id=m.session_id AND c.user_id=m.owner_id
		    JOIN sruzen_requests r ON r.id=m.request_id AND r.owner_id=m.owner_id
		   WHERE m.owner_id=$1 AND m.session_id=$2
		     AND ($3=0 OR (m.created_at,m.id)<(SELECT t.created_at,t.id FROM chat_messages t
		      WHERE t.id=$3 AND t.owner_id=$1 AND t.session_id=$2))
		     AND m.expires_at>now() AND r.state='complete'
		   ORDER BY m.created_at DESC,m.id DESC LIMIT $4`, ownerID, sessionID, before, pageSize+1)
		return err
	})
	if err != nil {
		return nil, 0, err
	}
	var next int64
	if len(messages) > pageSize {
		messages = messages[:pageSize]
		next = messages[pageSize-1].ID
	}
	reverseMessages(messages)
	return messages, next, nil
}

func (s *Service) readMessages(ctx context.Context, tx pgx.Tx, query string, args ...any) ([]Message, error) {
	rows, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	messages := make([]Message, 0)
	for rows.Next() {
		var m Message
		var keyID string
		var sealed []byte
		if err := rows.Scan(&m.ID, &m.OwnerID, &m.Role, &sealed, &keyID, &m.CreatedAt, &m.ExpiresAt, &m.Crisis); err != nil {
			return nil, err
		}
		m.Text, err = s.content.OpenString(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, messageAAD(m.ID, m.OwnerID))
		if err != nil {
			return nil, internalError()
		}
		messages = append(messages, m)
	}
	return messages, rows.Err()
}

func reverseMessages(messages []Message) {
	for left, right := 0, len(messages)-1; left < right; left, right = left+1, right-1 {
		messages[left], messages[right] = messages[right], messages[left]
	}
}

func invalidChatCursor() error {
	return httpapi.BadRequest("zen_invalid_cursor", "Некорректная страница")
}
