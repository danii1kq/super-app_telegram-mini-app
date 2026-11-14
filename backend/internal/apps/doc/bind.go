package doc

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

func (c *Client) BindOperator(ctx context.Context, chatID int64, handle, password string) error {
	if c.baseURL == "" || c.token == "" {
		return fmt.Errorf("Панель оператора пока не настроена")
	}
	body, err := json.Marshal(map[string]any{"chat_id": chatID, "operator": handle, "password": password})
	if err != nil {
		return err
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/api/internal/operator/bind", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("Docgen недоступен")
	}
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-SruNal-Relay-Secret", c.token)
	response, err := c.http.Do(r)
	if err != nil {
		return fmt.Errorf("Docgen недоступен, попробуйте позже")
	}
	defer response.Body.Close()
	if response.StatusCode == 200 {
		return nil
	}
	var result struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&result) == nil && result.Error.Message != "" && len(result.Error.Message) < 500 {
		return fmt.Errorf("%s", result.Error.Message)
	}
	return fmt.Errorf("Не удалось привязать оператора")
}
