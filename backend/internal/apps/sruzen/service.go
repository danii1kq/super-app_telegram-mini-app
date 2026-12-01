package sruzen

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

type Service struct {
	pool        *postgres.Pool
	reportPool  *postgres.Pool
	content     *secure.Cipher
	options     Options
	provider    Provider
	testAdapter bool

	global       chan struct{}
	deepSeekSlot chan struct{}
	mu           sync.Mutex
	cancels      map[int64]map[string]context.CancelFunc
	rates        map[int64][]time.Time
	rateSweep    time.Time
}

type previewContextKey struct{}

func NewService(pool *postgres.Pool, content *secure.Cipher, options Options) (*Service, error) {
	provider, testAdapter, err := providerFor(options)
	if err != nil {
		return nil, err
	}
	return &Service{
		pool: pool, reportPool: pool, content: content, options: options, provider: provider,
		testAdapter: testAdapter, global: make(chan struct{}, 2), deepSeekSlot: make(chan struct{}, 1),
		cancels: make(map[int64]map[string]context.CancelFunc), rates: make(map[int64][]time.Time),
	}, nil
}

func (s *Service) SetReportReviewPool(pool *postgres.Pool) { s.reportPool = pool }

// CancelAccess interrupts same-process work after the access change commits.
// The database also invalidates existing reservations and memory jobs.
func (s *Service) CancelAccess(ownerID int64) { s.cancelAccount(ownerID) }

func consentVersionFor(provider Provider) int {
	if _, external := provider.(*OpenCodeProvider); external {
		return externalConsentVersion
	}
	return RequiredConsentVersion
}

func (s *Service) generationProvider(ctx context.Context) (Provider, bool) {
	if s.options.GenerationEnabled && s.provider != nil {
		return s.provider, s.testAdapter
	}
	if preview, _ := ctx.Value(previewContextKey{}).(bool); preview && s.options.AdminPreview {
		return TestProvider{}, true
	}
	return nil, false
}

func (s *Service) Consent(ctx context.Context, ownerID int64) (Consent, error) {
	provider, test := s.generationProvider(ctx)
	preview, _ := ctx.Value(previewContextKey{}).(bool)
	required := consentVersionFor(provider)
	consent := Consent{RequiredVersion: required, GenerationEnabled: provider != nil, TestAdapter: test,
		DeepSeekCheck: preview && s.options.AdminPreview}
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := requireAccess(ctx, tx); err != nil {
			return err
		}
		var revoked *time.Time
		err := tx.QueryRow(ctx, `SELECT version, revoked_at FROM sruzen_consents WHERE user_id=$1`, ownerID).Scan(&consent.Version, &revoked)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		consent.Accepted = err == nil && revoked == nil && consent.Version >= required
		return err
	})
	return consent, err
}

func (s *Service) AcceptConsent(ctx context.Context, ownerID int64, version int) (Consent, error) {
	provider, _ := s.generationProvider(ctx)
	if version != consentVersionFor(provider) {
		return Consent{}, httpapi.BadRequest("zen_consent_version", "Требуется актуальная версия согласия")
	}
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if err := requireAccess(ctx, tx); err != nil {
			return err
		}
		_, err := tx.Exec(ctx,
			`INSERT INTO sruzen_consents(user_id,version,accepted_at,revoked_at,updated_at)
			 VALUES($1,$2,now(),NULL,now()) ON CONFLICT(user_id) DO UPDATE SET
			 version=CASE WHEN sruzen_consents.revoked_at IS NULL
			              THEN greatest(sruzen_consents.version,excluded.version) ELSE excluded.version END,
			 accepted_at=now(),revoked_at=NULL,updated_at=now()`, ownerID, version)
		return err
	})
	if err != nil {
		return Consent{}, err
	}
	return s.Consent(ctx, ownerID)
}

func (s *Service) RevokeConsent(ctx context.Context, ownerID int64) error {
	return s.clear(ctx, ownerID, true)
}

func (s *Service) ClearHistory(ctx context.Context, ownerID int64) error {
	return s.clear(ctx, ownerID, false)
}

func (s *Service) clear(ctx context.Context, ownerID int64, revoke bool) error {
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		for _, query := range []string{`DELETE FROM user_memory WHERE user_id=$1`,
			`DELETE FROM chat_sessions WHERE user_id=$1`, `DELETE FROM sruzen_requests WHERE owner_id=$1`} {
			if _, err := tx.Exec(ctx, query, ownerID); err != nil {
				return err
			}
		}
		if !revoke {
			return nil
		}
		_, err := tx.Exec(ctx, `INSERT INTO sruzen_consents(user_id,version,accepted_at,revoked_at,updated_at)
			 VALUES($1,$2,now(),now(),now())
			 ON CONFLICT(user_id) DO UPDATE SET revoked_at=now(),updated_at=now()`, ownerID, RequiredConsentVersion)
		return err
	})
	if err == nil {
		s.cancelAccount(ownerID)
	}
	return err
}

func (s *Service) History(ctx context.Context, ownerID int64) ([]Message, error) {
	messages := make([]Message, 0)
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		var err error
		messages, err = s.readMessages(ctx, tx, `SELECT m.id,m.owner_id,m.role,m.ciphertext,m.key_id,m.created_at,
		       least(m.expires_at,c.updated_at+interval '90 days'),m.is_crisis
		  FROM chat_messages m
		  JOIN chat_sessions c ON c.id=m.session_id AND c.user_id=m.owner_id
		  JOIN sruzen_requests r ON r.id=m.request_id AND r.owner_id=m.owner_id
		  WHERE m.owner_id=$1 AND m.expires_at>now() AND c.updated_at>now()-interval '90 days' AND r.state='complete'
		  ORDER BY m.id DESC LIMIT 200`, ownerID)
		return err
	})
	reverseMessages(messages)
	return messages, err
}

func (s *Service) Send(ctx context.Context, ownerID int64, clientID, text, language string) (Result, error) {
	return s.sendToSession(ctx, ownerID, 0, clientID, text, language)
}

func (s *Service) sendToSession(ctx context.Context, ownerID, sessionID int64, clientID, text, language string) (Result, error) {
	if strings.TrimSpace(text) == "" || len([]rune(text)) > maxInputRunes {
		return Result{}, httpapi.Validation(map[string]string{"text": "Введите от 1 до 2000 символов"}, "Проверьте сообщение")
	}
	if language != "ru" && language != "kk" && language != "en" {
		return Result{}, httpapi.Validation(map[string]string{"language": "Доступны ru, kk или en"}, "Проверьте язык")
	}
	if !s.allowSend(ownerID, time.Now()) {
		return Result{}, ErrRateLimited
	}
	provider, _ := s.generationProvider(ctx)
	// The original route used a hash without a session prefix. Keep its keys stable.
	payload := language + "\x00" + text
	if sessionID != 0 {
		payload = strconv.FormatInt(sessionID, 10) + "\x00" + payload
	}
	hash := sha256.Sum256([]byte(payload))
	reserved, err := s.reserve(ctx, ownerID, sessionID, clientID, hex.EncodeToString(hash[:]), text, consentVersionFor(provider))
	if err != nil {
		return Result{}, err
	}
	if reserved.existing != nil {
		result := *reserved.existing
		result.GenerationEnabled = provider != nil
		return result, nil
	}

	callCtx, cancel := context.WithCancel(ctx)
	s.trackCancel(ownerID, clientID, cancel)
	defer func() {
		s.untrackCancel(ownerID, clientID)
		cancel()
	}()

	failed := "zen_cancelled"
	defer func() {
		if failed != "" {
			failCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
			defer cancel()
			s.fail(failCtx, ownerID, reserved.requestID, failed)
		}
	}()

	history, summary, err := s.requestContext(callCtx, ownerID, reserved)
	if err != nil {
		return Result{}, err
	}
	if crisisConversation(text, history) {
		result, err := s.finalize(callCtx, ownerID, reserved, crisisReply(language), true, "")
		if err == nil {
			failed = ""
		}
		result.GenerationEnabled = provider != nil
		return result, err
	}
	if outsideWellbeingScope(text) {
		result, err := s.finalize(callCtx, ownerID, reserved, scopeReply(language), false, "")
		if err == nil {
			failed = ""
		}
		result.GenerationEnabled = provider != nil
		return result, err
	}
	if provider == nil {
		failed = "zen_model_unavailable"
		return Result{}, ErrModelUnavailable
	}
	select {
	case s.global <- struct{}{}:
		defer func() { <-s.global }()
	case <-callCtx.Done():
		return Result{}, callCtx.Err()
	default:
		failed = "zen_busy"
		return Result{}, ErrGlobalBusy
	}

	contextMessages := make([]Message, 0, len(history))
	for _, message := range history {
		if !message.Crisis {
			contextMessages = append(contextMessages, message)
		}
	}
	prompt := buildPrompt(language, text, contextMessages, summary)
	prompt.SessionID = reserved.sessionID
	if err := callCtx.Err(); err != nil {
		return Result{}, err
	}
	answer, err := provider.Generate(callCtx, prompt)
	if err != nil {
		if callCtx.Err() != nil {
			return Result{}, callCtx.Err()
		}
		failed = "zen_model_unavailable"
		return Result{}, ErrModelUnavailable
	}
	answer, _ = safeReply(language, answer)
	memoryLanguage := language
	if _, ok := provider.(MemorySummarizer); !ok || !safeMemoryText(text) {
		memoryLanguage = ""
	}
	result, err := s.finalize(callCtx, ownerID, reserved, answer, false, memoryLanguage)
	if err == nil {
		failed = ""
	}
	result.GenerationEnabled = true
	return result, err
}

func (s *Service) reserve(ctx context.Context, ownerID, sessionID int64, clientID, hash, text string, requiredConsent int) (reservation, error) {
	var reserved reservation
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		version, err := activeConsent(ctx, tx, ownerID)
		if err != nil {
			return err
		}
		if version < requiredConsent {
			return ErrConsentRequired
		}
		reserved.consentVersion = version
		if sessionID == 0 {
			err = tx.QueryRow(ctx, `SELECT id FROM chat_sessions WHERE user_id=$1 AND legacy`, ownerID).Scan(&sessionID)
			if errors.Is(err, pgx.ErrNoRows) {
				err = tx.QueryRow(ctx, `INSERT INTO chat_sessions(user_id,title,legacy)
				 VALUES($1,'Предыдущие беседы',true) RETURNING id`, ownerID).Scan(&sessionID)
			}
			if err != nil {
				return err
			}
		}
		reserved.sessionID = sessionID
		reserved.legacy, err = activeSession(ctx, tx, ownerID, sessionID)
		if err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `UPDATE sruzen_requests SET state='failed',error_code='zen_cancelled'
		   WHERE owner_id=$1 AND state='active' AND expires_at<=now()`, ownerID); err != nil {
			return err
		}
		var existingID int64
		var existingHash, state string
		var existingUserID, existingAssistantID *int64
		err = tx.QueryRow(ctx, `SELECT id,request_hash,state,user_message_id,assistant_message_id
			   FROM sruzen_requests WHERE owner_id=$1 AND client_id=$2`, ownerID, clientID).
			Scan(&existingID, &existingHash, &state, &existingUserID, &existingAssistantID)
		if err == nil {
			if existingHash != hash {
				return ErrRequestConflict
			}
			switch state {
			case "complete":
				if existingUserID == nil || existingAssistantID == nil {
					return ErrRequestInFlight
				}
				user, err := s.messageInTx(ctx, tx, ownerID, *existingUserID)
				if err != nil {
					return err
				}
				assistant, err := s.messageInTx(ctx, tx, ownerID, *existingAssistantID)
				if err != nil {
					return err
				}
				reserved.existing = &Result{UserMessage: user, Message: assistant, Crisis: user.Crisis, Help: user.Crisis}
				return nil
			case "active":
				return ErrRequestInFlight
			case "failed":
				if existingUserID == nil {
					return ErrRequestInFlight
				}
			default:
				return ErrRequestInFlight
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		var busy bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM sruzen_requests
		  WHERE owner_id=$1 AND state='active' AND expires_at>now())`, ownerID).Scan(&busy); err != nil {
			return err
		}
		if busy {
			return ErrAccountBusy
		}
		if existingID != 0 {
			reserved.requestID, reserved.userMessageID = existingID, *existingUserID
			return tx.QueryRow(ctx, `UPDATE sruzen_requests
			  SET state='active',error_code=NULL,expires_at=now()+interval '2 minutes',
			      consent_version=$3,updated_at=now()
			  WHERE id=$1 AND owner_id=$2 RETURNING created_at`, existingID, ownerID, version).Scan(&reserved.createdAt)
		}

		err = tx.QueryRow(ctx, `INSERT INTO sruzen_requests(owner_id,session_id,client_id,request_hash,consent_version,expires_at)
			 VALUES($1,$2,$3,$4,$5,now()+interval '2 minutes') RETURNING id,created_at`, ownerID, sessionID, clientID, hash, version).
			Scan(&reserved.requestID, &reserved.createdAt)
		if err != nil {
			return err
		}
		reserved.userMessageID, err = s.insertMessage(ctx, tx, ownerID, reserved, "user", text, false)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE sruzen_requests SET user_message_id=$2 WHERE id=$1`, reserved.requestID, reserved.userMessageID)
		return err
	})
	return reserved, err
}

func (s *Service) insertMessage(ctx context.Context, tx pgx.Tx, ownerID int64, reserved reservation, role, text string, crisis bool) (int64, error) {
	temporary, err := s.content.SealString("", "sruzen:pending")
	if err != nil {
		return 0, err
	}
	var id int64
	err = tx.QueryRow(ctx, `INSERT INTO chat_messages(request_id,owner_id,session_id,role,ciphertext,key_id,expires_at,is_crisis)
		VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $7 THEN now()+interval '7 days' ELSE timestamptz '9999-12-31 UTC' END,$8) RETURNING id`,
		reserved.requestID, ownerID, reserved.sessionID, role, temporary.Ciphertext, temporary.KeyID, reserved.legacy, crisis).Scan(&id)
	if err != nil {
		return 0, err
	}
	sealed, err := s.content.SealString(text, messageAAD(id, ownerID))
	if err != nil {
		return 0, err
	}
	_, err = tx.Exec(ctx, `UPDATE chat_messages SET ciphertext=$2,key_id=$3 WHERE id=$1`, id, sealed.Ciphertext, sealed.KeyID)
	return id, err
}

func (s *Service) messageInTx(ctx context.Context, tx pgx.Tx, ownerID, id int64) (Message, error) {
	messages, err := s.readMessages(ctx, tx, `SELECT m.id,m.owner_id,m.role,m.ciphertext,m.key_id,m.created_at,
		       least(m.expires_at,c.updated_at+interval '90 days'),m.is_crisis
		  FROM chat_messages m JOIN chat_sessions c ON c.id=m.session_id AND c.user_id=m.owner_id
		  WHERE m.id=$1 AND m.owner_id=$2 AND m.expires_at>now() AND c.updated_at>now()-interval '90 days'`, id, ownerID)
	if err != nil {
		return Message{}, err
	}
	if len(messages) == 0 {
		return Message{}, ErrRequestInFlight
	}
	return messages[0], nil
}

func liveReservation(ctx context.Context, tx pgx.Tx, ownerID int64, reserved reservation) error {
	if err := requireAccess(ctx, tx); err != nil {
		return err
	}
	var current bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(
	    SELECT 1 FROM sruzen_requests r
	    JOIN sruzen_consents c ON c.user_id=r.owner_id
	    JOIN chat_sessions s ON s.id=r.session_id AND s.user_id=r.owner_id
	   WHERE r.id=$1 AND r.owner_id=$2 AND r.state='active' AND r.expires_at>now()
	     AND c.revoked_at IS NULL AND c.version=$3 AND s.updated_at>now()-interval '90 days')`,
		reserved.requestID, ownerID, reserved.consentVersion).Scan(&current)
	if err == nil && !current {
		return context.Canceled
	}
	return err
}

func (s *Service) requestContext(ctx context.Context, ownerID int64, reserved reservation) ([]Message, string, error) {
	var messages []Message
	var summary string
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := liveReservation(ctx, tx, ownerID, reserved); err != nil {
			return err
		}
		var err error
		messages, err = s.readMessages(ctx, tx, `SELECT m.id,m.owner_id,m.role,m.ciphertext,m.key_id,m.created_at,
		       m.expires_at,m.is_crisis
		  FROM chat_messages m JOIN sruzen_requests r ON r.id=m.request_id AND r.owner_id=m.owner_id
		  WHERE m.owner_id=$1 AND m.session_id=$2 AND r.state='complete' AND m.expires_at>now() AND m.id<$3
		  ORDER BY m.id DESC LIMIT $4`, ownerID, reserved.sessionID, reserved.userMessageID, contextMessages)
		if err != nil {
			return err
		}
		state, err := s.memoryInTx(ctx, tx, ownerID)
		summary = state.Summary
		return err
	})
	reverseMessages(messages)
	return messages, summary, err
}

func (s *Service) finalize(ctx context.Context, ownerID int64, reserved reservation, answer string, crisis bool, memoryLanguage string) (Result, error) {
	var result Result
	err := s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if err := liveReservation(ctx, tx, ownerID, reserved); err != nil {
			return err
		}
		assistantID, err := s.insertMessage(ctx, tx, ownerID, reserved, "assistant", answer, crisis)
		if err != nil {
			return err
		}
		kind := "generated"
		if crisis {
			kind = "crisis"
			if _, err := tx.Exec(ctx, `UPDATE chat_messages SET is_crisis=true WHERE id=$1 AND owner_id=$2`, reserved.userMessageID, ownerID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE sruzen_requests
		  SET state='complete',kind=$2,assistant_message_id=$3,updated_at=now(),memory_eligible=$5,
		      expires_at=CASE WHEN $4 THEN created_at+interval '7 days' ELSE timestamptz '9999-12-31 UTC' END
		  WHERE id=$1`, reserved.requestID, kind, assistantID, reserved.legacy, memoryLanguage != ""); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE chat_sessions SET updated_at=now() WHERE id=$1 AND user_id=$2`, reserved.sessionID, ownerID); err != nil {
			return err
		}
		result.Message, err = s.messageInTx(ctx, tx, ownerID, assistantID)
		if err != nil {
			return err
		}
		result.UserMessage, err = s.messageInTx(ctx, tx, ownerID, reserved.userMessageID)
		if err != nil {
			return err
		}
		result.Crisis, result.Help = crisis, crisis
		if memoryLanguage != "" {
			return s.queueMemory(ctx, tx, ownerID, result.UserMessage, memoryLanguage)
		}
		return nil
	})
	return result, err
}

func (s *Service) fail(ctx context.Context, ownerID, requestID int64, code string) {
	_ = s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `UPDATE sruzen_requests SET state='failed',error_code=$3,updated_at=now(),
		   expires_at=now()+interval '1 day' WHERE id=$1 AND owner_id=$2 AND state='active'`, requestID, ownerID, code)
		return err
	})
}

func (s *Service) allowSend(ownerID int64, now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	cutoff := now.Add(-time.Minute)
	if s.rateSweep.Before(cutoff) {
		for id, dates := range s.rates {
			if dates[len(dates)-1].Before(cutoff) {
				delete(s.rates, id)
			}
		}
		s.rateSweep = now
	}
	dates := s.rates[ownerID]
	for len(dates) > 0 && !dates[0].After(cutoff) {
		dates = dates[1:]
	}
	if len(dates) == 12 {
		return false
	}
	s.rates[ownerID] = append(dates, now)
	return true
}

func (s *Service) trackCancel(ownerID int64, key string, cancel context.CancelFunc) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancels[ownerID] == nil {
		s.cancels[ownerID] = make(map[string]context.CancelFunc)
	}
	s.cancels[ownerID][key] = cancel
}

func (s *Service) untrackCancel(ownerID int64, key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.cancels[ownerID], key)
	if len(s.cancels[ownerID]) == 0 {
		delete(s.cancels, ownerID)
	}
}

func (s *Service) cancelAccount(ownerID int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, cancel := range s.cancels[ownerID] {
		cancel()
	}
}

func (s *Service) CleanupExpired(ctx context.Context) error {
	if s.pool == nil {
		return nil
	}
	_, err := s.pool.Exec(ctx, `SELECT sruzen_cleanup_chat()`)
	return err
}

func (s *Service) RunCleanup(ctx context.Context) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		cleanupCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
		_ = s.CleanupExpired(cleanupCtx)
		cancel()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func messageAAD(messageID, ownerID int64) string {
	return fmt.Sprintf("sruzen_message:%d:owner:%d", messageID, ownerID)
}
