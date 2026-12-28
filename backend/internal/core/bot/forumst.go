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
	http    http.Client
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
		http: http.Client{
			Timeout: 8 * time.Second,
			// The private header and the confirmation payload must stay on this endpoint.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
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
	resp, err := c.http.Do(req)
	if err != nil {
		return 0, fmt.Errorf("forumst: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return resp.StatusCode, fmt.Errorf("forumst: status %d", resp.StatusCode)
	}
	const limit = 1 << 20
	raw, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return resp.StatusCode, fmt.Errorf("forumst: read: %w", err)
	}
	if len(raw) > limit {
		return resp.StatusCode, fmt.Errorf("forumst: response too large")
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return resp.StatusCode, fmt.Errorf("forumst: decode: %w", err)
	}
	return resp.StatusCode, nil
}

func (c *ForumstClient) Lookup(ctx context.Context, start string) (*ForumstPrompt, int, error) {
	var prompt ForumstPrompt
	status, err := c.post(ctx, "/internal/telegram/lookup", map[string]string{"start": start}, &prompt)
	if err != nil {
		return nil, status, err
	}
	if strings.TrimSpace(prompt.Title) == "" {
		return nil, status, fmt.Errorf("forumst: missing prompt title")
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
	if !result.OK || (!result.Already && result.State != "confirmed" && result.State != "denied") {
		return nil, status, fmt.Errorf("forumst: decision not acknowledged")
	}
	return &result, status, nil
}
