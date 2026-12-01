package sruzen

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

const (
	OpenCodeGoBaseURL     = "https://opencode.ai/inference/go/openai/v1"
	OpenCodeDeepSeekModel = "deepseek-v4.1-flash"
	openCodeBeamModel     = "beam-free"
	deepSeekReplyTokens   = 900
	providerTimeout       = 30 * time.Second
)

var (
	errDeepSeekAuth        = &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "zen_deepseek_auth", Message: "OpenCode отклонил ключ API"}
	errDeepSeekAccess      = &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "zen_deepseek_access", Message: "OpenCode не разрешил доступ к DeepSeek. Проверьте подписку и разрешённые регионы"}
	errDeepSeekQuota       = &httpapi.Error{Status: http.StatusTooManyRequests, Code: "zen_deepseek_quota", Message: "OpenCode ограничил запросы. Проверьте доступную квоту"}
	errDeepSeekTimeout     = &httpapi.Error{Status: http.StatusGatewayTimeout, Code: "zen_deepseek_timeout", Message: "OpenCode не ответил вовремя"}
	errDeepSeekTruncated   = &httpapi.Error{Status: http.StatusBadGateway, Code: "zen_deepseek_truncated", Message: "Ответ DeepSeek прервался по лимиту токенов"}
	errDeepSeekEmpty       = &httpapi.Error{Status: http.StatusBadGateway, Code: "zen_deepseek_empty", Message: "DeepSeek вернул пустой ответ"}
	errDeepSeekUnsafe      = &httpapi.Error{Status: http.StatusBadGateway, Code: "zen_deepseek_unsafe", Message: "Ответ DeepSeek не прошёл проверку"}
	errDeepSeekUnavailable = &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "zen_deepseek_unavailable", Message: "Шлюз OpenCode временно недоступен"}
	errDeepSeekRequest     = &httpapi.Error{Status: http.StatusBadGateway, Code: "zen_deepseek_request", Message: "OpenCode отклонил запрос к DeepSeek"}
)

// MemorySummarizer sees only app-selected evidence. It can propose a summary;
// the service controls whether it is stored and later sent as approved context.
type MemorySummarizer interface {
	Summarize(context.Context, string, []string) (string, error)
}

// TestProvider is deterministic and makes no network calls. It is enabled only
// by an explicitly insecure development configuration, never as a paid fallback.
type TestProvider struct{}

func (TestProvider) Generate(_ context.Context, request GenerateRequest) (string, error) {
	input := ""
	for index := len(request.Messages) - 1; index >= 0; index-- {
		if request.Messages[index].Role == "user" {
			input = request.Messages[index].Content
			break
		}
	}
	language := normalizeLanguage(request.Language, input)
	switch language {
	case "kk":
		return "Сені естіп тұрмын; бұл ойды бөліскенің маңызды. Қазір өзіңе жеңіл бір қадамды таңдауға болады: сәл тынығу немесе сенімді адаммен байланысу. Саған қайсысы ыңғайлы?", nil
	case "en":
		return "I hear that this matters to you. You could choose one small step, such as taking a brief pause or contacting someone you trust. Which option feels more manageable?", nil
	default:
		return "Я слышу, что это для тебя важно. Можно выбрать один небольшой шаг: сделать короткую паузу или связаться с близким человеком. Какой вариант кажется более посильным?", nil
	}
}

// OpenCodeProvider is a bounded, text-only Chat Completions adapter.
type OpenCodeProvider struct {
	client    *http.Client
	endpoint  string
	apiKey    string
	model     string
	allowBeam bool
}

func NewOpenCodeProvider(baseURL, apiKey, model string) (*OpenCodeProvider, error) {
	if apiKey == "" || model == "" {
		return nil, errors.New("sruzen: opencode is not configured")
	}
	baseURL = strings.TrimRight(baseURL, "/")
	address, err := url.Parse(baseURL)
	if err != nil || address.String() != OpenCodeGoBaseURL {
		return nil, errors.New("sruzen: invalid opencode base URL")
	}
	return &OpenCodeProvider{
		client: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		endpoint: baseURL + "/chat/completions",
		apiKey:   apiKey,
		model:    model,
	}, nil
}

func (p *OpenCodeProvider) Generate(ctx context.Context, input GenerateRequest) (string, error) {
	if p.model == OpenCodeDeepSeekModel {
		return p.CheckDeepSeek(ctx, input)
	}
	text, err := p.complete(ctx, input, 700, 0.4, p.allowBeam)
	if err != nil {
		return "", err
	}
	reply, _ := safeReply(input.Language, text)
	return reply, nil
}

// CheckDeepSeek uses one bounded attempt. The admin handler supplies a fixed
// example without loading any conversation data.
func (p *OpenCodeProvider) CheckDeepSeek(ctx context.Context, input GenerateRequest) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, providerTimeout)
	defer cancel()
	text, _, err := p.attempt(ctx, input, OpenCodeDeepSeekModel, p.sessionIdentifier(input.SessionID), deepSeekReplyTokens, 0, "low")
	if err != nil {
		return "", err
	}
	reply, safe := safeReply(input.Language, text)
	if !safe {
		return "", errDeepSeekUnsafe
	}
	return reply, nil
}

func (p *OpenCodeProvider) complete(ctx context.Context, input GenerateRequest, maxTokens int, temperature float64, allowBeam bool) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, providerTimeout)
	defer cancel()
	session := p.sessionIdentifier(input.SessionID)
	if !allowBeam || p.model == openCodeBeamModel {
		text, _, err := p.attempt(ctx, input, p.model, session, maxTokens, temperature, "")
		return text, err
	}
	primary, cancelPrimary := context.WithTimeout(ctx, 20*time.Second)
	text, retryable, err := p.attempt(primary, input, p.model, session, maxTokens, temperature, "")
	cancelPrimary()
	if !retryable || ctx.Err() != nil {
		return text, err
	}
	text, _, err = p.attempt(ctx, input, openCodeBeamModel, session, maxTokens, temperature, "")
	return text, err
}

func (p *OpenCodeProvider) sessionIdentifier(sessionID int64) string {
	if sessionID == 0 {
		var nonce [16]byte
		_, _ = rand.Read(nonce[:])
		return base64.RawURLEncoding.EncodeToString(nonce[:])
	}
	digest := hmac.New(sha256.New, []byte(p.apiKey))
	digest.Write([]byte("sruzen/open-code/session/" + strconv.FormatInt(sessionID, 10)))
	return base64.RawURLEncoding.EncodeToString(digest.Sum(nil)[:16])
}

func (p *OpenCodeProvider) attempt(ctx context.Context, input GenerateRequest, model, session string, maxTokens int, temperature float64, reasoningEffort string) (string, bool, error) {
	started := time.Now()
	status, tokens := 0, 0
	logLevel := slog.LevelDebug
	if model == OpenCodeDeepSeekModel && input.SessionID == 0 {
		logLevel = slog.LevelInfo
	}
	defer func() {
		slog.Log(ctx, logLevel, "sruzen provider call", "status", status, "duration_ms", time.Since(started).Milliseconds(), "tokens", tokens)
	}()
	type message struct {
		Role    string `json:"role"`
		Content string `json:"content"`
	}
	messages := make([]message, 0, len(input.Messages))
	for _, item := range input.Messages {
		messages = append(messages, message{Role: item.Role, Content: item.Content})
	}
	var requestedTemperature *float64
	if reasoningEffort == "" {
		requestedTemperature = &temperature
	}
	body, err := json.Marshal(struct {
		Model           string    `json:"model"`
		Messages        []message `json:"messages"`
		MaxTokens       int       `json:"max_tokens"`
		Temperature     *float64  `json:"temperature,omitempty"`
		ReasoningEffort string    `json:"reasoning_effort,omitempty"`
		Stream          bool      `json:"stream"`
	}{Model: model, Messages: messages, MaxTokens: maxTokens, Temperature: requestedTemperature, ReasoningEffort: reasoningEffort})
	if err != nil {
		return "", false, internalError()
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, p.endpoint, bytes.NewReader(body))
	if err != nil {
		return "", false, internalError()
	}
	request.Header.Set("Authorization", "Bearer "+p.apiKey)
	request.Header.Set("User-Agent", "SruZen/0.4.7")
	request.Header.Set("X-OpenCode-Session", session)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := p.client.Do(request)
	if err != nil {
		var networkError net.Error
		timedOut := errors.Is(err, context.DeadlineExceeded) ||
			(errors.As(err, &networkError) && networkError.Timeout())
		if timedOut {
			return "", true, providerFailure(model, errDeepSeekTimeout)
		}
		return "", false, providerFailure(model, errDeepSeekUnavailable)
	}
	defer response.Body.Close()
	status = response.StatusCode
	if response.StatusCode != http.StatusOK {
		return "", status >= 500 && status <= 599, openCodeHTTPFailure(model, status)
	}
	// Read the full bounded reply so it cannot be displayed partially.
	const maxResponseBytes = 256 << 10
	data, err := io.ReadAll(io.LimitReader(response.Body, maxResponseBytes+1))
	if err != nil || len(data) > maxResponseBytes {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
			return "", true, providerFailure(model, errDeepSeekTimeout)
		}
		return "", false, providerFailure(model, errDeepSeekUnavailable)
	}
	var payload struct {
		Model string `json:"model"`
		Usage struct {
			TotalTokens int `json:"total_tokens"`
		} `json:"usage"`
		Choices []struct {
			FinishReason string `json:"finish_reason"`
			Message      struct {
				Role         string            `json:"role"`
				Content      string            `json:"content"`
				ToolCalls    []json.RawMessage `json:"tool_calls"`
				FunctionCall *json.RawMessage  `json:"function_call"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(data, &payload); err != nil || len(payload.Choices) != 1 {
		return "", false, providerFailure(model, errDeepSeekUnavailable)
	}
	if payload.Usage.TotalTokens > 0 {
		tokens = payload.Usage.TotalTokens
	}
	// Some gateways omit model in a successful response; an explicitly different
	// model is rejected rather than silently accepting automatic switching.
	if payload.Model != "" && payload.Model != model {
		return "", false, providerFailure(model, errDeepSeekUnavailable)
	}
	choice := payload.Choices[0]
	if choice.FinishReason == "length" {
		return "", false, providerFailure(model, errDeepSeekTruncated)
	}
	if choice.Message.Role != "assistant" || len(choice.Message.ToolCalls) != 0 || choice.Message.FunctionCall != nil ||
		(choice.FinishReason != "" && choice.FinishReason != "stop") {
		return "", false, providerFailure(model, errDeepSeekUnsafe)
	}
	if model == OpenCodeDeepSeekModel && strings.TrimSpace(choice.Message.Content) == "" {
		return "", false, errDeepSeekEmpty
	}
	return choice.Message.Content, false, nil
}

func providerFailure(model string, deepSeekError error) error {
	if model == OpenCodeDeepSeekModel {
		return deepSeekError
	}
	return ErrModelUnavailable
}

func openCodeHTTPFailure(model string, status int) error {
	switch status {
	case http.StatusUnauthorized:
		return providerFailure(model, errDeepSeekAuth)
	case http.StatusForbidden, http.StatusNotFound:
		return providerFailure(model, errDeepSeekAccess)
	case http.StatusPaymentRequired, http.StatusTooManyRequests:
		return providerFailure(model, errDeepSeekQuota)
	case http.StatusBadRequest, http.StatusUnprocessableEntity:
		return providerFailure(model, errDeepSeekRequest)
	case http.StatusRequestTimeout, http.StatusGatewayTimeout:
		return providerFailure(model, errDeepSeekTimeout)
	default:
		return providerFailure(model, errDeepSeekUnavailable)
	}
}

func providerFor(options Options) (Provider, bool, error) {
	if options.Provider != nil {
		return options.Provider, false, nil
	}
	if options.TestAdapter {
		if !options.DevInsecureKeys {
			return nil, false, errors.New("sruzen: test adapter requires insecure development mode")
		}
		return TestProvider{}, true, nil
	}
	if !options.GenerationEnabled || !options.ProviderApproved || options.OpenCodeAPIKey == "" || options.Model == "" {
		return nil, false, nil
	}
	provider, err := NewOpenCodeProvider(options.OpenCodeBaseURL, options.OpenCodeAPIKey, options.Model)
	if err != nil {
		return nil, false, fmt.Errorf("configure SruZen provider: %w", err)
	}
	provider.allowBeam = options.BeamApproved
	return provider, false, nil
}
