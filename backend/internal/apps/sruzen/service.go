package sruzen

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strconv"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

type Service struct {
	pool        *postgres.Pool
	content     *secure.Cipher
	options     Options
	provider    Provider
	testAdapter bool

	global   chan struct{}
	mu       sync.Mutex
	accounts map[int64]string
	cancels  map[int64]map[string]context.CancelFunc
}

func NewService(pool *postgres.Pool, content *secure.Cipher, options Options) (*Service, error) {
	provider, testAdapter, err := providerFor(options)
	if err != nil {
		return nil, err
	}
	return &Service{
		pool: pool, content: content, options: options, provider: provider,
		testAdapter: testAdapter, global: make(chan struct{}, 2),
		accounts: make(map[int64]string), cancels: make(map[int64]map[string]context.CancelFunc),
	}, nil
}

func (s *Service) Consent(ctx context.Context, ownerID int64) (Consent, error) {
	consent := s.consentFlags()
	if s.pool == nil {
		return consent, httpapi.Internal(internalError())
	}
	var version int
	var revoked *time.Time
	err := s.pool.QueryRow(ctx, `SELECT version, revoked_at FROM sruzen_consents WHERE user_id=$1`, ownerID).Scan(&version, &revoked)
	if errors.Is(err, pgx.ErrNoRows) {
		return consent, nil
	}
	if err != nil {
		return Consent{}, err
	}
	consent.Version = version
	consent.Accepted = revoked == nil && version >= RequiredConsentVersion
	return consent, nil
}

func (s *Service) AcceptConsent(ctx context.Context, ownerID int64, version int) (Consent, error) {
	if version != RequiredConsentVersion {
		return Consent{}, httpapi.BadRequest("zen_consent_version", "Требуется актуальная версия согласия")
	}
	if s.pool == nil {
		return Consent{}, httpapi.Internal(internalError())
	}
	_, err := s.pool.Exec(ctx,
		`INSERT INTO sruzen_consents(user_id,version,accepted_at,revoked_at,updated_at)
		 VALUES($1,$2,now(),NULL,now())
		 ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,
		 accepted_at=now(),revoked_at=NULL,updated_at=now()`, ownerID, version)
	if err != nil {
		return Consent{}, err
	}
	return s.Consent(ctx, ownerID)
}

func (s *Service) RevokeConsent(ctx context.Context, ownerID int64) error {
	if s.pool == nil {
		return httpapi.Internal(internalError())
	}
	// Delete first. Cascades remove requests, messages and report excerpts;
	// finalize can therefore never resurrect a late provider response.
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM sruzen_requests WHERE owner_id=$1`, ownerID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx,
			`INSERT INTO sruzen_consents(user_id,version,accepted_at,revoked_at,updated_at)
			 VALUES($1,$2,now(),now(),now())
			 ON CONFLICT(user_id) DO UPDATE SET revoked_at=now(),updated_at=now()`, ownerID, RequiredConsentVersion)
		return err
	})
	s.cancelAccount(ownerID)
	return err
}

func (s *Service) ClearHistory(ctx context.Context, ownerID int64) error {
	if s.pool == nil {
		return httpapi.Internal(internalError())
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM sruzen_requests WHERE owner_id=$1`, ownerID)
	s.cancelAccount(ownerID)
	return err
}

func (s *Service) History(ctx context.Context, ownerID int64) ([]Message, error) {
	if s.pool == nil {
		return nil, httpapi.Internal(internalError())
	}
	rows, err := s.pool.Query(ctx,
		`SELECT id,owner_id,role,ciphertext,key_id,created_at,expires_at
		   FROM sruzen_messages
		  WHERE owner_id=$1 AND expires_at>now()
		  ORDER BY created_at,id LIMIT 200`, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	messages := make([]Message, 0, 16)
	for rows.Next() {
		var message Message
		var sealed []byte
		var keyID string
		if err := rows.Scan(&message.ID, &message.OwnerID, &message.Role, &sealed, &keyID, &message.CreatedAt, &message.ExpiresAt); err != nil {
			return nil, err
		}
		message.Text, err = s.content.OpenString(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, messageAAD(message.ID, ownerID))
		if err != nil {
			return nil, internalError()
		}
		messages = append(messages, message)
	}
	return messages, rows.Err()
}

func (s *Service) Send(ctx context.Context, ownerID int64, clientID, text, language string) (Result, error) {
	if s.pool == nil {
		return Result{}, httpapi.Internal(internalError())
	}
	if text == "" || len([]rune(text)) > maxInputRunes {
		return Result{}, httpapi.Validation(map[string]string{"text": "Введите от 1 до 4000 символов"}, "Проверьте сообщение")
	}
	if language != "ru" && language != "kk" && language != "en" {
		return Result{}, httpapi.Validation(map[string]string{"language": "Доступны ru, kk или en"}, "Проверьте язык")
	}
	hash := sha256.Sum256([]byte(language + "\x00" + text))
	reserved, err := s.reserve(ctx, ownerID, clientID, hex.EncodeToString(hash[:]), text)
	if err != nil || reserved.existing != nil {
		if reserved.existing != nil {
			result := *reserved.existing
			result.GenerationEnabled = s.options.GenerationEnabled
			return result, nil
		}
		return Result{}, err
	}
	if err := s.beginLocal(ownerID, clientID); err != nil {
		s.fail(context.Background(), reserved.requestID, "zen_request_in_flight")
		return Result{}, err
	}
	defer s.endLocal(ownerID, clientID)

	callCtx, cancel := context.WithCancel(ctx)
	s.trackCancel(ownerID, clientID, cancel)
	defer func() {
		s.untrackCancel(ownerID, clientID)
		cancel()
	}()

	history, err := s.historyBefore(callCtx, ownerID, reserved.createdAt, reserved.userMessageID)
	if err != nil {
		s.fail(context.Background(), reserved.requestID, "zen_internal")
		return Result{}, err
	}
	if crisisConversation(text, history) {
		return s.completeCrisis(callCtx, ownerID, reserved, language)
	}
	if !s.options.GenerationEnabled || s.provider == nil {
		s.fail(context.Background(), reserved.requestID, "zen_model_unavailable")
		return Result{}, ErrModelUnavailable
	}
	select {
	case s.global <- struct{}{}:
		defer func() { <-s.global }()
	case <-callCtx.Done():
		s.fail(context.Background(), reserved.requestID, "zen_cancelled")
		return Result{}, callCtx.Err()
	default:
		s.fail(context.Background(), reserved.requestID, "zen_busy")
		return Result{}, ErrGlobalBusy
	}

	providerHistory, err := s.providerHistoryBefore(callCtx, ownerID, reserved.createdAt, reserved.userMessageID)
	if err != nil {
		s.fail(context.Background(), reserved.requestID, "zen_internal")
		return Result{}, err
	}
	answer, err := s.provider.Generate(callCtx, buildPrompt(language, text, providerHistory))
	if err != nil {
		code := "zen_model_unavailable"
		if callCtx.Err() != nil {
			code = "zen_cancelled"
		}
		s.fail(context.Background(), reserved.requestID, code)
		if callCtx.Err() != nil {
			return Result{}, callCtx.Err()
		}
		return Result{}, ErrModelUnavailable
	}
	answer, _ = safeReply(language, answer)
	return s.finalize(callCtx, ownerID, reserved, answer, false)
}

func (s *Service) reserve(ctx context.Context, ownerID int64, clientID, hash, text string) (reservation, error) {
	var reserved reservation
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		// Serialize reservations per account so a concurrent retry observes the
		// committed active/complete row instead of racing the unique constraint.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, ownerID); err != nil {
			return err
		}
		var version int
		err := tx.QueryRow(ctx,
			`SELECT version FROM sruzen_consents
			  WHERE user_id=$1 AND revoked_at IS NULL AND version>=$2 FOR SHARE`, ownerID, RequiredConsentVersion).Scan(&version)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConsentRequired
		}
		if err != nil {
			return err
		}
		var activeID int64
		err = tx.QueryRow(ctx,
			`SELECT id FROM sruzen_requests WHERE owner_id=$1 AND state='active' AND expires_at>now()
			  ORDER BY id LIMIT 1 FOR UPDATE`, ownerID).Scan(&activeID)
		if err == nil && activeID != 0 {
			return ErrAccountBusy
		}
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		var existingID int64
		var existingHash, state string
		var existingUserID, existingAssistantID *int64
		var errorCode *string
		err = tx.QueryRow(ctx,
			`SELECT id,request_hash,state,user_message_id,assistant_message_id,error_code
			   FROM sruzen_requests WHERE owner_id=$1 AND client_id=$2 FOR UPDATE`, ownerID, clientID).
			Scan(&existingID, &existingHash, &state, &existingUserID, &existingAssistantID, &errorCode)
		if err == nil {
			if existingHash != hash {
				return ErrRequestConflict
			}
			switch state {
			case "complete":
				if existingUserID == nil || existingAssistantID == nil {
					return internalError()
				}
				result, err := s.resultInTx(ctx, tx, ownerID, *existingUserID, *existingAssistantID)
				if err != nil {
					return err
				}
				reserved.existing = &result
				return nil
			case "active":
				return ErrRequestInFlight
			case "failed":
				if errorCode != nil && *errorCode == "zen_model_unavailable" {
					return ErrModelUnavailable
				}
				return ErrRequestInFlight
			default:
				return ErrRequestInFlight
			}
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		reserved.consentVersion = version
		if err := tx.QueryRow(ctx,
			`INSERT INTO sruzen_requests(owner_id,client_id,request_hash,consent_version)
			 VALUES($1,$2,$3,$4) RETURNING id,created_at,expires_at`, ownerID, clientID, hash, version).
			Scan(&reserved.requestID, &reserved.createdAt, &reserved.expiresAt); err != nil {
			return err
		}
		// Insert with a temporary authenticated ciphertext, then replace it with
		// ciphertext bound to the real message id inside the same transaction.
		temporary, err := s.content.SealString("", "sruzen:pending")
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`INSERT INTO sruzen_messages(request_id,owner_id,role,ciphertext,key_id,created_at,expires_at)
			 VALUES($1,$2,'user',$3,$4,$5,$6) RETURNING id`, reserved.requestID, ownerID,
			temporary.Ciphertext, temporary.KeyID, reserved.createdAt, reserved.expiresAt).Scan(&reserved.userMessageID); err != nil {
			return err
		}
		sealed, err := s.content.SealString(text, messageAAD(reserved.userMessageID, ownerID))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`UPDATE sruzen_messages SET ciphertext=$2,key_id=$3 WHERE id=$1`,
			reserved.userMessageID, sealed.Ciphertext, sealed.KeyID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE sruzen_requests SET user_message_id=$2 WHERE id=$1`, reserved.requestID, reserved.userMessageID)
		return err
	})
	return reserved, err
}

func (s *Service) resultInTx(ctx context.Context, tx pgx.Tx, ownerID, userID, assistantID int64) (Result, error) {
	user, err := s.messageInTx(ctx, tx, ownerID, userID)
	if err != nil {
		return Result{}, err
	}
	assistant, err := s.messageInTx(ctx, tx, ownerID, assistantID)
	if err != nil {
		return Result{}, err
	}
	var kind string
	if err := tx.QueryRow(ctx, `SELECT kind FROM sruzen_requests WHERE id=(SELECT request_id FROM sruzen_messages WHERE id=$1)`, userID).Scan(&kind); err != nil {
		return Result{}, err
	}
	return Result{Message: assistant, UserMessage: user, Crisis: kind == "crisis", Help: kind == "crisis"}, nil
}

func (s *Service) messageInTx(ctx context.Context, tx pgx.Tx, ownerID, id int64) (Message, error) {
	var message Message
	var sealed []byte
	var keyID string
	err := tx.QueryRow(ctx,
		`SELECT id,owner_id,role,ciphertext,key_id,created_at,expires_at FROM sruzen_messages
		  WHERE id=$1 AND owner_id=$2 AND expires_at>now()`, id, ownerID).
		Scan(&message.ID, &message.OwnerID, &message.Role, &sealed, &keyID, &message.CreatedAt, &message.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Message{}, ErrRequestInFlight
	}
	if err != nil {
		return Message{}, err
	}
	message.Text, err = s.content.OpenString(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, messageAAD(id, ownerID))
	return message, err
}

func (s *Service) historyBefore(ctx context.Context, ownerID int64, before time.Time, excludeID int64) ([]Message, error) {
	return s.historyBeforeFiltered(ctx, ownerID, before, excludeID, false)
}

// providerHistoryBefore excludes crisis requests entirely. They remain visible
// to the owner in history, but must never become provider context on a later,
// ordinary message.
func (s *Service) providerHistoryBefore(ctx context.Context, ownerID int64, before time.Time, excludeID int64) ([]Message, error) {
	return s.historyBeforeFiltered(ctx, ownerID, before, excludeID, true)
}

func (s *Service) historyBeforeFiltered(ctx context.Context, ownerID int64, before time.Time, excludeID int64, generatedOnly bool) ([]Message, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT m.id,m.owner_id,m.role,m.ciphertext,m.key_id,m.created_at,m.expires_at
		   FROM sruzen_messages m JOIN sruzen_requests r ON r.id=m.request_id
		  WHERE m.owner_id=$1 AND m.expires_at>now() AND m.created_at<$2 AND m.id<>$3
		    AND ($5::boolean=false OR r.kind='generated')
		  ORDER BY m.created_at DESC,m.id DESC LIMIT $4`, ownerID, before, excludeID, contextMessages, generatedOnly)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	reversed := make([]Message, 0, contextMessages)
	for rows.Next() {
		var message Message
		var sealed []byte
		var keyID string
		if err := rows.Scan(&message.ID, &message.OwnerID, &message.Role, &sealed, &keyID, &message.CreatedAt, &message.ExpiresAt); err != nil {
			return nil, err
		}
		message.Text, err = s.content.OpenString(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, messageAAD(message.ID, ownerID))
		if err != nil {
			return nil, internalError()
		}
		reversed = append(reversed, message)
	}
	for left, right := 0, len(reversed)-1; left < right; left, right = left+1, right-1 {
		reversed[left], reversed[right] = reversed[right], reversed[left]
	}
	return reversed, rows.Err()
}

func (s *Service) completeCrisis(ctx context.Context, ownerID int64, reserved reservation, language string) (Result, error) {
	return s.finalizeKind(ctx, ownerID, reserved, crisisReply(language), true, "crisis")
}

func (s *Service) finalize(ctx context.Context, ownerID int64, reserved reservation, answer string, crisis bool) (Result, error) {
	return s.finalizeKind(ctx, ownerID, reserved, answer, crisis, "generated")
}

func (s *Service) finalizeKind(ctx context.Context, ownerID int64, reserved reservation, answer string, crisis bool, kind string) (Result, error) {
	var result Result
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var state string
		var version int
		err := tx.QueryRow(ctx,
			`SELECT r.state,c.version FROM sruzen_requests r
			  JOIN sruzen_consents c ON c.user_id=r.owner_id
			 WHERE r.id=$1 AND r.owner_id=$2 AND r.state='active' AND r.expires_at>now()
			   AND c.revoked_at IS NULL AND c.version>=$3
			 FOR UPDATE OF r`, reserved.requestID, ownerID, RequiredConsentVersion).Scan(&state, &version)
		if errors.Is(err, pgx.ErrNoRows) {
			return context.Canceled
		}
		if err != nil {
			return err
		}
		temporary, err := s.content.SealString("", "sruzen:pending")
		if err != nil {
			return err
		}
		var assistantID int64
		if err := tx.QueryRow(ctx,
			`INSERT INTO sruzen_messages(request_id,owner_id,role,ciphertext,key_id,created_at,expires_at)
			 VALUES($1,$2,'assistant',$3,$4,now(),now()+$5::interval) RETURNING id,created_at,expires_at`,
			reserved.requestID, ownerID, temporary.Ciphertext, temporary.KeyID, Retention).
			Scan(&assistantID, &result.Message.CreatedAt, &result.Message.ExpiresAt); err != nil {
			return err
		}
		sealed, err := s.content.SealString(answer, messageAAD(assistantID, ownerID))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE sruzen_messages SET ciphertext=$2,key_id=$3 WHERE id=$1`, assistantID, sealed.Ciphertext, sealed.KeyID); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx,
			`UPDATE sruzen_requests SET state='complete',kind=$2,assistant_message_id=$3,updated_at=now()
			  WHERE id=$1 AND state='active'`, reserved.requestID, kind, assistantID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return context.Canceled
		}
		result.Message = Message{ID: assistantID, OwnerID: ownerID, Role: "assistant", Text: answer, CreatedAt: result.Message.CreatedAt, ExpiresAt: result.Message.ExpiresAt}
		userMessage, err := s.messageInTx(ctx, tx, ownerID, reserved.userMessageID)
		if err != nil {
			return err
		}
		result.UserMessage = userMessage
		result.Crisis, result.Help = crisis, crisis
		return nil
	})
	if err != nil {
		return Result{}, err
	}
	result.GenerationEnabled = s.options.GenerationEnabled
	return result, nil
}

func (s *Service) fail(ctx context.Context, requestID int64, code string) {
	_, _ = s.pool.Exec(ctx,
		`UPDATE sruzen_requests SET state='failed',error_code=$2,updated_at=now() WHERE id=$1 AND state='active'`, requestID, code)
}

func (s *Service) beginLocal(ownerID int64, clientID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, busy := s.accounts[ownerID]; busy {
		return ErrAccountBusy
	}
	s.accounts[ownerID] = clientID
	return nil
}

func (s *Service) endLocal(ownerID int64, clientID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.accounts[ownerID] == clientID {
		delete(s.accounts, ownerID)
	}
}

func (s *Service) trackCancel(ownerID int64, clientID string, cancel context.CancelFunc) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancels[ownerID] == nil {
		s.cancels[ownerID] = make(map[string]context.CancelFunc)
	}
	s.cancels[ownerID][clientID] = cancel
}

func (s *Service) untrackCancel(ownerID int64, clientID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.cancels[ownerID], clientID)
	if len(s.cancels[ownerID]) == 0 {
		delete(s.cancels, ownerID)
	}
}

func (s *Service) cancelAccount(ownerID int64) {
	s.mu.Lock()
	cancels := make([]context.CancelFunc, 0, len(s.cancels[ownerID]))
	for _, cancel := range s.cancels[ownerID] {
		cancels = append(cancels, cancel)
	}
	s.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
}

func (s *Service) CleanupExpired(ctx context.Context) error {
	if s.pool == nil {
		return nil
	}
	// Requests own their messages and excerpts, so deleting expired requests is
	// enough; the second statement covers any future detached message rows.
	if _, err := s.pool.Exec(ctx, `DELETE FROM sruzen_requests WHERE expires_at<=now()`); err != nil {
		return err
	}
	if _, err := s.pool.Exec(ctx, `DELETE FROM sruzen_messages WHERE expires_at<=now()`); err != nil {
		return err
	}
	return s.cleanupReports(ctx)
}

// RunCleanup runs in every API process, not only in the optional worker. The
// single-API deployment therefore has bounded process-local concurrency and a
// reliable retention loop without a distributed lease.
func (s *Service) RunCleanup(ctx context.Context) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			cleanupCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
			_ = s.CleanupExpired(cleanupCtx)
			cancel()
		}
	}
}

func (s *Service) consentFlags() Consent {
	return Consent{RequiredVersion: RequiredConsentVersion, GenerationEnabled: s.options.GenerationEnabled, TestAdapter: s.testAdapter}
}

func messageAAD(messageID, ownerID int64) string {
	return "sruzen_message:" + strconv.FormatInt(messageID, 10) + ":owner:" + strconv.FormatInt(ownerID, 10)
}
