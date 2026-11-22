package httpapi

import (
	"net/url"
	"strconv"
)

const BranchPageSize = 30

// BranchCursor parses the keyset for a complete reply branch.
func BranchCursor(query url.Values) (int64, int64, error) {
	parent, err := strconv.ParseInt(query.Get("parent_id"), 10, 64)
	if err != nil || parent <= 0 {
		return 0, 0, BadRequest("invalid_parent_id", "Некорректный ID комментария")
	}
	var after int64
	if raw := query.Get("after"); raw != "" {
		after, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || after < 0 {
			return 0, 0, BadRequest("invalid_cursor", "Некорректный курсор")
		}
	}
	return parent, after, nil
}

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

func CommentFocus(query url.Values) (int64, error) {
	target, err := strconv.ParseInt(query.Get("comment_id"), 10, 64)
	if err != nil || target <= 0 {
		return 0, BadRequest("invalid_id", "Некорректный ID комментария")
	}
	return target, nil
}
