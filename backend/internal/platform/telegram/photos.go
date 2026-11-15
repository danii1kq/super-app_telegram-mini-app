package telegram

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// PhotoSize is one size of a profile photo.
type PhotoSize struct {
	FileID       string `json:"file_id"`
	FileUniqueID string `json:"file_unique_id"`
	Width        int    `json:"width"`
	Height       int    `json:"height"`
	FileSize     int    `json:"file_size"`
}

// UserProfilePhotos is the Bot API answer for getUserProfilePhotos.
type UserProfilePhotos struct {
	TotalCount int           `json:"total_count"`
	Photos     [][]PhotoSize `json:"photos"`
}

// ProfilePhoto returns the largest photo of a user, or nil when there is none.
//
// The call is the only way a server learns a person's avatar: a Mini App cannot
// read it, and a client-supplied URL must never be trusted.
func (c *Client) ProfilePhoto(ctx context.Context, userID int64) (*PhotoSize, error) {
	url := fmt.Sprintf("%s/bot%s/getUserProfilePhotos?user_id=%d&limit=1", c.baseURL, c.token, userID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("telegram: request: %w", err)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("telegram: profile photos: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("telegram: read: %w", err)
	}
	var parsed struct {
		OK          bool               `json:"ok"`
		Description string             `json:"description"`
		Result      UserProfilePhotos  `json:"result"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("telegram: decode: %w", err)
	}
	if !parsed.OK {
		return nil, &APIError{Description: parsed.Description}
	}
	if len(parsed.Result.Photos) == 0 || len(parsed.Result.Photos[0]) == 0 {
		return nil, nil
	}
	// The last entry is the largest size Telegram keeps.
	sizes := parsed.Result.Photos[0]
	largest := sizes[len(sizes)-1]
	return &largest, nil
}

// DownloadFile fetches a file by id and returns its bytes.
//
// The URL Telegram hands out contains the bot token, so it is used here and
// never leaves this package.
func (c *Client) DownloadFile(ctx context.Context, fileID string, limit int64) ([]byte, error) {
	infoURL := fmt.Sprintf("%s/bot%s/getFile?file_id=%s", c.baseURL, c.token, fileID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, infoURL, nil)
	if err != nil {
		return nil, fmt.Errorf("telegram: request: %w", err)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("telegram: get file: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("telegram: read: %w", err)
	}
	var parsed struct {
		OK          bool   `json:"ok"`
		Description string `json:"description"`
		Result      struct {
			FilePath string `json:"file_path"`
			FileSize int64  `json:"file_size"`
		} `json:"result"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("telegram: decode: %w", err)
	}
	if !parsed.OK {
		return nil, &APIError{Description: parsed.Description}
	}
	if parsed.Result.FilePath == "" {
		return nil, &APIError{Description: "file path is empty"}
	}
	if parsed.Result.FileSize > limit {
		return nil, &APIError{Description: "file is too large"}
	}

	downloadURL := fmt.Sprintf("%s/file/bot%s/%s", c.baseURL, c.token, parsed.Result.FilePath)
	fileReq, err := http.NewRequestWithContext(ctx, http.MethodGet, downloadURL, nil)
	if err != nil {
		return nil, fmt.Errorf("telegram: request: %w", err)
	}
	fileResp, err := c.http.Do(fileReq)
	if err != nil {
		return nil, fmt.Errorf("telegram: download: %w", err)
	}
	defer fileResp.Body.Close()
	if fileResp.StatusCode != http.StatusOK {
		return nil, &APIError{Description: fmt.Sprintf("download status %d", fileResp.StatusCode)}
	}
	content, err := io.ReadAll(io.LimitReader(fileResp.Body, limit))
	if err != nil {
		return nil, fmt.Errorf("telegram: read file: %w", err)
	}
	return content, nil
}

// avatarTimeout bounds one avatar refresh so a slow Telegram never holds a
// profile request open.
const avatarTimeout = 8 * time.Second
