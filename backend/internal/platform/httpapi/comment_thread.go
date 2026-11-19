package httpapi

import (
	"net/url"
	"strconv"
)

// ThreadParent distinguishes a legacy flat list, the root page, and a reply page.
func ThreadParent(query url.Values) (*int64, error) {
	view, raw := query.Get("view"), query.Get("parent_id")
	if view == "" && raw == "" {
		return nil, nil
	}
	if view != "thread" {
		return nil, BadRequest("invalid_comment_view", "Некорректный режим комментариев")
	}
	if raw == "" {
		return new(int64), nil
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		return nil, BadRequest("invalid_parent_id", "Некорректный ID комментария")
	}
	return &id, nil
}
