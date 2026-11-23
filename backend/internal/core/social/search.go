package social

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

var searchableText = regexp.MustCompile(`[\p{L}\p{N}]{3}`)
var escapeLike = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func feedSearchPattern(input string) (string, error) {
	query := strings.TrimSpace(input)
	if query == "" {
		return "", nil
	}
	if utf8.RuneCountInString(query) > 120 || strings.ContainsRune(query, 0) || !searchableText.MatchString(query) {
		return "", httpapi.BadRequest("invalid_feed_search", "Введите от 3 до 120 символов для поиска")
	}
	return "%" + escapeLike.Replace(query) + "%", nil
}

// Match candidate IDs in two branches so each can use its own index. The
// visibility and feed-mode predicates on the outer query also apply to matches.
const feedSearchSQL = `
 AND p.audience = 'public'
 AND p.id IN (
     SELECT hit.id FROM social_posts hit
     WHERE hit.audience = 'public' AND hit.deleted_at IS NULL AND hit.hidden_at IS NULL
       AND ($2::bigint = 0 OR hit.id < $2) AND hit.body_public ILIKE $6
     UNION
     SELECT hit.id FROM users author JOIN social_posts hit ON hit.author_id = author.id
     WHERE hit.audience = 'public' AND hit.deleted_at IS NULL AND hit.hidden_at IS NULL
       AND ($2::bigint = 0 OR hit.id < $2) AND author.public_name ILIKE $6
 )`
