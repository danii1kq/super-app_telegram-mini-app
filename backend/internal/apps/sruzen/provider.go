package sruzen

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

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

// OpenCodeProvider is a bounded, non-streaming Chat Completions adapter. It
// uses exactly the configured model and never switches models or falls back to
// a paid model. Callers must keep it disabled unless explicitly configured.
type OpenCodeProvider struct {
	client  *http.Client
	baseURL string
	apiKey  string
	model   string
}

func NewOpenCodeProvider(baseURL, apiKey, model string) (*OpenCodeProvider, error) {
	if apiKey == "" || model == "" {
		return nil, errors.New("sruzen: opencode is not configured")
	}
	address, err := url.Parse(strings.TrimRight(baseURL, "/") + "/chat/completions")
	if err != nil || address.Scheme != "https" || address.Hostname() == "" || address.User != nil || address.Fragment != "" {
		return nil, errors.New("sruzen: invalid opencode base URL")
	}
	return &OpenCodeProvider{
		client:  &http.Client{Timeout: 45 * time.Second},
		baseURL: strings.TrimRight(baseURL, "/"),
		apiKey:  apiKey,
		model:   model,
	}, nil
}

func (p *OpenCodeProvider) Generate(ctx context.Context, input GenerateRequest) (string, error) {
	body, err := json.Marshal(struct {
		Model       string          `json:"model"`
		Messages    []PromptMessage `json:"messages"`
		MaxTokens   int             `json:"max_tokens"`
		Temperature float64         `json:"temperature"`
		Stream      bool            `json:"stream"`
	}{Model: p.model, Messages: input.Messages, MaxTokens: 700, Temperature: 0.4, Stream: false})
	if err != nil {
		return "", internalError()
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, p.baseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return "", internalError()
	}
	request.Header.Set("Authorization", "Bearer "+p.apiKey)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := p.client.Do(request)
	if err != nil {
		return "", ErrModelUnavailable
	}
	defer response.Body.Close()
	// Never include a provider response body in an error or a log. The bound
	// also prevents an accidental HTML/error page from consuming much memory.
	if response.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 1<<20))
		return "", ErrModelUnavailable
	}
	var payload struct {
		Model   string `json:"model"`
		Choices []struct {
			Message struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	decoder := json.NewDecoder(io.LimitReader(response.Body, 1<<20))
	if err := decoder.Decode(&payload); err != nil || len(payload.Choices) != 1 {
		return "", ErrModelUnavailable
	}
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		return "", ErrModelUnavailable
	}
	if payload.Choices[0].Message.Role != "assistant" {
		return "", ErrModelUnavailable
	}
	// Some gateways omit model in a successful response; an explicitly different
	// model is rejected rather than silently accepting automatic switching.
	if payload.Model != "" && payload.Model != p.model {
		return "", ErrModelUnavailable
	}
	text, _ := safeReply(input.Language, payload.Choices[0].Message.Content)
	return text, nil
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
	if options.OpenCodeAPIKey == "" || options.Model == "" {
		return nil, false, nil
	}
	provider, err := NewOpenCodeProvider(options.OpenCodeBaseURL, options.OpenCodeAPIKey, options.Model)
	if err != nil {
		return nil, false, fmt.Errorf("configure SruZen provider: %w", err)
	}
	return provider, false, nil
}
