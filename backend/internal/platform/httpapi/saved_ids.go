package httpapi

import (
	"strconv"
	"strings"
)

// SavedIDs decodes a collection page, whose entries already have an order on the client.
func SavedIDs(raw string) ([]int64, error) {
	const max = 20
	invalid := BadRequest("invalid_saved_ids", "Укажите от 1 до 20 ID сохранённых публикаций")
	if raw == "" || len(raw) > max*20-1 {
		return nil, invalid
	}
	values := strings.Split(raw, ",")
	if len(values) > max {
		return nil, invalid
	}
	ids := make([]int64, 0, len(values))
	seen := make(map[int64]bool, len(values))
	for _, value := range values {
		id, err := strconv.ParseInt(value, 10, 64)
		if err != nil || id < 1 || strconv.FormatInt(id, 10) != value {
			return nil, invalid
		}
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	return ids, nil
}
