// Package sruzen implements private, short-lived wellbeing conversations.
// It is not a clinical service and never stores patient records or diagnoses.
package sruzen

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

const (
	RequiredConsentVersion = 2
	externalConsentVersion = 3
	Retention              = 7 * 24 * time.Hour
	maxInputRunes          = 2000
	maxReplyRunes          = 6000
	contextMessages        = 8
)

var (
	ErrAccessRequired   = &httpapi.Error{Status: http.StatusForbidden, Code: "zen_access_required", Message: "Доступ к SruZen закрыт"}
	ErrConsentRequired  = &httpapi.Error{Status: http.StatusForbidden, Code: "zen_consent_required", Message: "Подтвердите условия SruZen"}
	ErrModelUnavailable = &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "zen_model_unavailable", Message: "Модель SruZen временно недоступна"}
	ErrRequestInFlight  = &httpapi.Error{Status: http.StatusConflict, Code: "zen_request_in_flight", Message: "Запрос SruZen ещё выполняется"}
	ErrRequestConflict  = &httpapi.Error{Status: http.StatusConflict, Code: "zen_request_conflict", Message: "Ключ отправки уже использован для другого текста"}
	ErrAccountBusy      = &httpapi.Error{Status: http.StatusConflict, Code: "zen_request_in_flight", Message: "Дождитесь завершения текущего запроса SruZen"}
	ErrGlobalBusy       = &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "zen_busy", Message: "SruZen сейчас занят. Повторите запрос позже"}
	ErrRateLimited      = &httpapi.Error{Status: http.StatusTooManyRequests, Code: "zen_rate_limited", Message: "Подождите минуту перед следующей отправкой"}
)

type Message struct {
	ID        int64
	OwnerID   int64
	Role      string
	Text      string
	CreatedAt time.Time
	ExpiresAt time.Time
	Crisis    bool
}

type Consent struct {
	Accepted          bool
	Version           int
	RequiredVersion   int
	GenerationEnabled bool
	TestAdapter       bool
	DeepSeekCheck     bool
}

type Result struct {
	Message           Message
	UserMessage       Message
	Crisis            bool
	Help              bool
	GenerationEnabled bool
}

type PromptMessage struct {
	Role    string
	Content string
}

type GenerateRequest struct {
	Language  string
	Messages  []PromptMessage
	SessionID int64
}

type Provider interface {
	Generate(context.Context, GenerateRequest) (string, error)
}

type Options struct {
	GenerationEnabled     bool
	TestAdapter           bool
	DevInsecureKeys       bool
	Provider              Provider
	OpenCodeAPIKey        string
	OpenCodeBaseURL       string
	Model                 string
	ProviderApproved      bool
	BeamApproved          bool
	AdminPreview          bool
	DeepSeekCheckApproved bool
}

type reservation struct {
	requestID      int64
	sessionID      int64
	legacy         bool
	userMessageID  int64
	consentVersion int
	createdAt      time.Time
	existing       *Result
}

func internalError() error {
	// Deliberately static: provider bodies, message text and idempotency keys
	// must never enter an API error or its log message.
	return errors.New("sruzen: private operation failed")
}
