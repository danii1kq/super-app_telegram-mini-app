package bot

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// ForumstClient talks to the FORUMST backend over the private Docker network.
// The Telegram bot token stays in SruNal; FORUMST authenticates this client
// with its own shared secret.
type ForumstClient struct {
	BaseURL string
	Secret  string
	HTTP    *http.Client
}

type ForumstPrompt struct {
	ChallengeID string `json:"challenge_id"`
	Purpose     string `json:"purpose"`
	Title       string `json:"title"`
	Detail      string `json:"detail"`
	Nickname    string `json:"nickname"`
	ExpiresAt   string `json:"expires_at"`
	Confirm     string `json:"confirm_label"`
	Deny        string `json:"deny_label"`
}

type ForumstDecisionResult struct {
	OK      bool   `json:"ok"`
	State   string `json:"state"`
	Outcome string `json:"outcome"`
	Already bool   `json:"already"`
}

func NewForumstClient(baseURL, secret string) *ForumstClient {
	return &ForumstClient{
		BaseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		Secret:  strings.TrimSpace(secret),
		HTTP:    &http.Client{Timeout: 8 * time.Second},
	}
}

func (c *ForumstClient) Enabled() bool {
	return c != nil && c.BaseURL != "" && c.Secret != ""
}

func (c *ForumstClient) post(ctx context.Context, path string, payload any, out any) (int, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return 0, fmt.Errorf("forumst: marshal: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+path, bytes.NewReader(body))
	if err != nil {
		return 0, fmt.Errorf("forumst: request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Forumst-Bot-Secret", c.Secret)
	client := c.HTTP
	if client == nil {
		client = &http.Client{Timeout: 8 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, fmt.Errorf("forumst: %w", err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return resp.StatusCode, fmt.Errorf("forumst: read: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		var apiError struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(raw, &apiError) == nil && apiError.Error != "" {
			return resp.StatusCode, fmt.Errorf("%s", apiError.Error)
		}
		return resp.StatusCode, fmt.Errorf("forumst: status %d", resp.StatusCode)
	}
	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			return resp.StatusCode, fmt.Errorf("forumst: decode: %w", err)
		}
	}
	return resp.StatusCode, nil
}

func (c *ForumstClient) Lookup(ctx context.Context, start string) (*ForumstPrompt, int, error) {
	var prompt ForumstPrompt
	status, err := c.post(ctx, "/internal/telegram/lookup", map[string]string{"start": start}, &prompt)
	if err != nil {
		return nil, status, err
	}
	return &prompt, status, nil
}

func (c *ForumstClient) Decision(ctx context.Context, start string, telegramID int64, username, decision string) (*ForumstDecisionResult, int, error) {
	var result ForumstDecisionResult
	status, err := c.post(ctx, "/internal/telegram/decision", map[string]any{
		"start":             start,
		"telegram_id":       telegramID,
		"telegram_username": username,
		"decision":          decision,
	}, &result)
	if err != nil {
		return nil, status, err
	}
	return &result, status, nil
}
