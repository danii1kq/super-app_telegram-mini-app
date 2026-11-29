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
	RequiredConsentVersion = 1
	Retention              = 7 * 24 * time.Hour
	maxInputRunes          = 4000
	maxReplyRunes          = 6000
	contextMessages        = 8
)

var (
	ErrConsentRequired  = &httpapi.Error{Status: http.StatusForbidden, Code: "zen_consent_required", Message: "Подтвердите условия SruZen"}
	ErrModelUnavailable = &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "zen_model_unavailable", Message: "Модель SruZen временно недоступна"}
	ErrRequestInFlight  = &httpapi.Error{Status: http.StatusConflict, Code: "zen_request_in_flight", Message: "Запрос SruZen ещё выполняется"}
	ErrRequestConflict  = &httpapi.Error{Status: http.StatusConflict, Code: "zen_request_conflict", Message: "Ключ отправки уже использован для другого текста"}
	ErrAccountBusy      = &httpapi.Error{Status: http.StatusConflict, Code: "zen_request_in_flight", Message: "Дождитесь завершения текущего запроса SruZen"}
	ErrGlobalBusy       = &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "zen_busy", Message: "SruZen сейчас занят. Повторите запрос позже"}
)

type Message struct {
	ID        int64
	OwnerID   int64
	Role      string
	Text      string
	CreatedAt time.Time
	ExpiresAt time.Time
}

type Consent struct {
	Accepted          bool
	Version           int
	RequiredVersion   int
	GenerationEnabled bool
	TestAdapter       bool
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
	Language string
	Messages []PromptMessage
}

type Provider interface {
	Generate(context.Context, GenerateRequest) (string, error)
}

type Options struct {
	GenerationEnabled bool
	TestAdapter       bool
	DevInsecureKeys   bool
	Provider          Provider
	OpenCodeAPIKey    string
	OpenCodeBaseURL   string
	Model             string
}

type reservation struct {
	requestID      int64
	userMessageID  int64
	consentVersion int
	createdAt      time.Time
	expiresAt      time.Time
	existing       *Result
}

func internalError() error {
	// Deliberately static: provider bodies, message text and idempotency keys
	// must never enter an API error or its log message.
	return errors.New("sruzen: private operation failed")
}
