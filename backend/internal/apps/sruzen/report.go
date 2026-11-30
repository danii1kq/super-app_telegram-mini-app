package sruzen

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

type Technical struct {
	Client   string `json:"client,omitempty"`
	Language string `json:"language,omitempty"`
}

type ReportInput struct {
	MessageID   string
	Category    string
	IncludePair bool
	UserID      string
	AssistantID string
	Technical   Technical
}

type Report struct {
	ID            int64
	Category      string
	Status        string
	CreatedAt     time.Time
	Technical     Technical
	HasExcerpt    bool
	UserText      string
	AssistantText string
}

func (s *Service) CreateReport(ctx context.Context, ownerID int64, clientID string, input ReportInput) (Report, error) {
	if s.pool == nil {
		return Report{}, httpapi.Internal(internalError())
	}
	if input.Category != "dangerous_advice" && input.Category != "incorrect_answer" && input.Category != "rude" && input.Category != "technical_error" {
		return Report{}, httpapi.Validation(map[string]string{"category": "Неизвестная категория"}, "Проверьте обращение")
	}
	messageID, err := strconv.ParseInt(input.MessageID, 10, 64)
	if err != nil || messageID < 1 {
		return Report{}, httpapi.BadRequest("zen_invalid_message", "Некорректное сообщение")
	}
	if len(input.Technical.Client) > 100 || len(input.Technical.Language) > 20 {
		return Report{}, httpapi.Validation(map[string]string{"technical": "Слишком длинные технические данные"}, "Проверьте обращение")
	}
	canonical, _ := json.Marshal(input)
	hash := sha256.Sum256(canonical)
	var report Report
	err = s.actorTx(ctx, ownerID, func(tx pgx.Tx) error {
		if err := lockChatOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if _, err := activeConsent(ctx, tx, ownerID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, ownerID); err != nil {
			return err
		}
		var existing Report
		var existingHash string
		var technical []byte
		err := tx.QueryRow(ctx,
			`SELECT id,category,status,created_at,technical,request_hash FROM sruzen_reports
			  WHERE owner_id=$1 AND client_id=$2 FOR UPDATE`, ownerID, clientID).
			Scan(&existing.ID, &existing.Category, &existing.Status, &existing.CreatedAt, &technical, &existingHash)
		if err == nil {
			if existingHash != hex.EncodeToString(hash[:]) {
				return ErrRequestConflict
			}
			_ = json.Unmarshal(technical, &existing.Technical)
			report = existing
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var role string
		err = tx.QueryRow(ctx,
			`SELECT m.role FROM chat_messages m JOIN chat_sessions s ON s.id=m.session_id AND s.user_id=m.owner_id
			  WHERE m.id=$1 AND m.owner_id=$2 AND m.expires_at>now() AND s.updated_at>now()-interval '90 days'`, messageID, ownerID).Scan(&role)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Сообщение SruZen не найдено")
		}
		if err != nil {
			return err
		}
		if role != "assistant" {
			return httpapi.BadRequest("zen_invalid_message", "Можно пожаловаться только на ответ")
		}
		technical, _ = json.Marshal(input.Technical)
		if err := tx.QueryRow(ctx,
			`INSERT INTO sruzen_reports(owner_id,client_id,request_hash,message_id,category,technical)
			 VALUES($1,$2,$3,$4,$5,$6) RETURNING id,category,status,created_at`,
			ownerID, clientID, hex.EncodeToString(hash[:]), messageID, input.Category, technical).
			Scan(&report.ID, &report.Category, &report.Status, &report.CreatedAt); err != nil {
			return err
		}
		report.Technical = input.Technical
		if !input.IncludePair {
			return nil
		}
		userID, parseErr := strconv.ParseInt(input.UserID, 10, 64)
		assistantID, assistantErr := strconv.ParseInt(input.AssistantID, 10, 64)
		if parseErr != nil || assistantErr != nil || userID < 1 || assistantID != messageID {
			return httpapi.BadRequest("zen_invalid_pair", "Некорректная пара сообщений")
		}
		var requestID int64
		var userSealed, assistantSealed []byte
		var userKeyID, assistantKeyID string
		var expiresAt time.Time
		err = tx.QueryRow(ctx,
			`SELECT u.request_id,u.ciphertext,u.key_id,a.ciphertext,a.key_id,
			        least(u.expires_at,a.expires_at,now()+interval '7 days')
			   FROM chat_messages u
			   JOIN chat_messages a ON a.request_id=u.request_id AND a.owner_id=u.owner_id
			  WHERE u.id=$1 AND a.id=$2 AND u.owner_id=$3 AND u.role='user' AND a.role='assistant'
			    AND u.expires_at>now() AND a.expires_at>now()`, userID, assistantID, ownerID).
			Scan(&requestID, &userSealed, &userKeyID, &assistantSealed, &assistantKeyID, &expiresAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.BadRequest("zen_invalid_pair", "Сообщения не образуют вашу пару")
		}
		if err != nil {
			return err
		}
		userText, err := s.content.OpenString(secure.Sealed{KeyID: userKeyID, Ciphertext: userSealed}, messageAAD(userID, ownerID))
		if err != nil {
			return internalError()
		}
		assistantText, err := s.content.OpenString(secure.Sealed{KeyID: assistantKeyID, Ciphertext: assistantSealed}, messageAAD(assistantID, ownerID))
		if err != nil {
			return internalError()
		}
		userCopy, err := s.content.SealString(userText, reportAAD(report.ID, ownerID, "user"))
		if err != nil {
			return err
		}
		assistantCopy, err := s.content.SealString(assistantText, reportAAD(report.ID, ownerID, "assistant"))
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx,
			`INSERT INTO sruzen_report_excerpts(report_id,request_id,user_message_id,assistant_message_id,
			 user_ciphertext,user_key_id,assistant_ciphertext,assistant_key_id,expires_at)
			 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, report.ID, requestID, userID, assistantID,
			userCopy.Ciphertext, userCopy.KeyID, assistantCopy.Ciphertext, assistantCopy.KeyID, expiresAt)
		return err
	})
	return report, err
}

func (s *Service) Reports(ctx context.Context, adminID int64, status string) ([]Report, error) {
	if status != "" && status != "all" && status != "new" && status != "review" && status != "closed" {
		return nil, httpapi.BadRequest("zen_invalid_report_status", "Некорректный статус")
	}
	rows, err := s.reportPool.Query(ctx,
		`SELECT r.id,r.category,r.status,r.created_at,r.technical,
		        e.user_ciphertext,e.user_key_id,e.assistant_ciphertext,e.assistant_key_id,r.owner_id
		   FROM sruzen_reports r
		   LEFT JOIN sruzen_report_excerpts e ON e.report_id=r.id AND e.expires_at>now()
		  WHERE r.expires_at>now() AND ($1='' OR $1='all' OR r.status=$1)
		  ORDER BY r.created_at DESC,r.id DESC LIMIT 200`, status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	reports := make([]Report, 0, 16)
	for rows.Next() {
		var report Report
		var technical []byte
		var userSealed, assistantSealed []byte
		var userKeyID, assistantKeyID *string
		var ownerID int64
		if err := rows.Scan(&report.ID, &report.Category, &report.Status, &report.CreatedAt, &technical,
			&userSealed, &userKeyID, &assistantSealed, &assistantKeyID, &ownerID); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(technical, &report.Technical)
		if userKeyID != nil && assistantKeyID != nil {
			report.HasExcerpt = true
			report.UserText, err = s.content.OpenString(secure.Sealed{KeyID: *userKeyID, Ciphertext: userSealed}, reportAAD(report.ID, ownerID, "user"))
			if err != nil {
				return nil, internalError()
			}
			report.AssistantText, err = s.content.OpenString(secure.Sealed{KeyID: *assistantKeyID, Ciphertext: assistantSealed}, reportAAD(report.ID, ownerID, "assistant"))
			if err != nil {
				return nil, internalError()
			}
		}
		reports = append(reports, report)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Audit ids/actions only. No excerpt, message text, request key or query body.
	_, err = s.reportPool.Exec(ctx, `INSERT INTO sruzen_report_audit(admin_id,action) VALUES($1,'view')`, adminID)
	return reports, err
}

func (s *Service) SetReportStatus(ctx context.Context, adminID, reportID int64, status string) (Report, error) {
	if status != "new" && status != "review" && status != "closed" {
		return Report{}, httpapi.Validation(map[string]string{"status": "Допустимы new, review или closed"}, "Проверьте статус")
	}
	var report Report
	var technical []byte
	err := s.reportPool.InTx(ctx, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx,
			`UPDATE sruzen_reports SET status=$2,updated_at=now() WHERE id=$1 AND expires_at>now()
			 RETURNING id,category,status,created_at,technical`, reportID, status).
			Scan(&report.ID, &report.Category, &report.Status, &report.CreatedAt, &technical)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Обращение SruZen не найдено")
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO sruzen_report_audit(admin_id,report_id,action) VALUES($1,$2,'status')`, adminID, reportID)
		return err
	})
	_ = json.Unmarshal(technical, &report.Technical)
	return report, err
}

func reportAAD(reportID, ownerID int64, role string) string {
	return "sruzen_report:" + strconv.FormatInt(reportID, 10) + ":owner:" + strconv.FormatInt(ownerID, 10) + ":" + role
}
