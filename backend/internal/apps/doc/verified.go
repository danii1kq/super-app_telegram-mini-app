package doc

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

// VerifiedOrder lets Docgen check ownership with the caller's signed identity.
func (c *Client) VerifiedOrder(ctx context.Context, initData, number string) (Order, error) {
	if initData == "" {
		return Order{}, httpapi.Unauthorized("Откройте приложение заново в Telegram")
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/api/orders/"+url.PathEscape(number), nil)
	if err != nil {
		return Order{}, err
	}
	r.Header.Set("X-Telegram-Init-Data", initData)
	response, err := c.http.Do(r)
	if err != nil {
		return Order{}, httpapi.Conflict("doc_unavailable", "Docgen временно недоступен")
	}
	defer response.Body.Close()
	if response.StatusCode == 404 {
		return Order{}, httpapi.NotFound("Заказ не найден")
	}
	if response.StatusCode != 200 {
		return Order{}, httpapi.Conflict("doc_error", "Не удалось прочитать заказ Docgen")
	}
	var result struct {
		Number     string    `json:"number"`
		Status     string    `json:"status"`
		Topics     string    `json:"topics"`
		Amount     int64     `json:"amount"`
		CreatedAt  time.Time `json:"createdAt"`
		ResultFile *struct{} `json:"resultFile"`
	}
	if err = json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result); err != nil {
		return Order{}, err
	}
	if result.Number != number || result.Amount < 0 || result.Amount > 1_000_000_000 {
		return Order{}, httpapi.Conflict("doc_error", "Некорректный заказ Docgen")
	}
	if result.Status == "completed" {
		result.Status = "ready"
	}
	return Order{Number: result.Number, Status: result.Status, Title: result.Topics, Amount: strconv.FormatInt(result.Amount*100, 10), CreatedAt: result.CreatedAt, HasResult: result.ResultFile != nil}, nil
}
