package social

import (
	"context"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

const commentSearchPageSize = 20

type commentHit struct {
	ID        int64          `json:"comment_id,string"`
	PostID    int64          `json:"post_id,string"`
	Name      string         `json:"author_name"`
	CreatedAt time.Time      `json:"created_at"`
	Snippet   commentSnippet `json:"snippet"`
}

type commentSnippet struct {
	Before string `json:"before"`
	Match  string `json:"match"`
	After  string `json:"after"`
}

func makeCommentSnippet(body string, start, length int) commentSnippet {
	const padding = 48
	runes := []rune(body)
	if start < 0 || start+length > len(runes) {
		start, length = 0, 0
	}
	first, last := max(0, start-padding), min(len(runes), start+length+padding)
	snippet := commentSnippet{
		Before: string(runes[first:start]),
		Match:  string(runes[start : start+length]),
		After:  string(runes[start+length : last]),
	}
	if first > 0 {
		snippet.Before = "…" + snippet.Before
	}
	if last < len(runes) {
		snippet.After += "…"
	}
	return snippet
}

const commentSearchSQL = `SELECT c.id, c.post_id, author.public_name, c.created_at, c.body_public,
	strpos(lower(c.body_public), lower($5))
 FROM social_comments c
 JOIN users author ON author.id=c.author_id
 JOIN social_posts p ON p.id=c.post_id
 JOIN users post_author ON post_author.id=p.author_id
 WHERE c.body_public IS NOT NULL AND c.body_public ILIKE $4
   AND p.audience='public' AND post_author.status='active'
   AND ` + visibleCommentSQL + ` AND ` + visiblePostSQL + `
   AND ($2::bigint=0 OR c.id<$2)
   AND ($3::text<>'saved' OR EXISTS (
     SELECT 1 FROM social_post_saves s WHERE s.post_id=p.id AND s.user_id=$1
   ))
   AND ($3<>'friends' OR EXISTS (
     SELECT 1 FROM social_friends f
     WHERE f.user_low=LEAST($1,p.author_id) AND f.user_high=GREATEST($1,p.author_id)
   ))
 ORDER BY c.id DESC LIMIT $6`

func (s *Service) findComments(ctx context.Context, viewer, before int64, mode, query, pattern string) ([]commentHit, error) {
	rows, err := s.pool.Query(ctx, commentSearchSQL, viewer, before, mode, pattern, query, commentSearchPageSize+1)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	hits := make([]commentHit, 0, commentSearchPageSize+1)
	length := utf8.RuneCountInString(query)
	for rows.Next() {
		var hit commentHit
		var body string
		var position int
		if err := rows.Scan(&hit.ID, &hit.PostID, &hit.Name, &hit.CreatedAt, &body, &position); err != nil {
			return nil, err
		}
		hit.Snippet = makeCommentSnippet(body, position-1, length)
		hits = append(hits, hit)
	}
	return hits, rows.Err()
}

func (h *Handler) searchComments(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	params := r.URL.Query()
	query := strings.TrimSpace(params.Get("q"))
	pattern, err := feedSearchPattern(query)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if pattern == "" {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_feed_search", "Введите от 3 до 120 символов для поиска"))
		return
	}
	mode := params.Get("mode")
	if mode != "" && mode != "saved" && mode != "friends" {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_feed_mode", "Некорректный режим ленты"))
		return
	}
	before, err := cursorID(params.Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	hits, err := h.service.findComments(ctx, user.ID, before, mode, query, pattern)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if len(hits) > commentSearchPageSize {
		hits = hits[:commentSearchPageSize]
		cursor := itoa(hits[len(hits)-1].ID)
		next = &cursor
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": hits, "next_before": next})
}
