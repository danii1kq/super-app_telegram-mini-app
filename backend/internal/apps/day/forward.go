package day

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

const forwardPrefix = "day_forward_"

var forwardToken = regexp.MustCompile(`^[A-Za-z0-9_-]{32}$`)
var explicitDate = regexp.MustCompile(`\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}(?:\.\d{2,4})?)\b`)
var explicitTime = regexp.MustCompile(`\b[0-9]{1,2}:[0-9]{2}\b`)
var weekdays = map[string]time.Weekday{
	"monday": time.Monday, "понедельник": time.Monday, "дүйсенбі": time.Monday,
	"tuesday": time.Tuesday, "вторник": time.Tuesday, "сейсенбі": time.Tuesday,
	"wednesday": time.Wednesday, "среда": time.Wednesday, "среду": time.Wednesday, "сәрсенбі": time.Wednesday,
	"thursday": time.Thursday, "четверг": time.Thursday, "бейсенбі": time.Thursday,
	"friday": time.Friday, "пятница": time.Friday, "пятницу": time.Friday, "жұма": time.Friday,
	"saturday": time.Saturday, "суббота": time.Saturday, "субботу": time.Saturday, "сенбі": time.Saturday,
	"sunday": time.Sunday, "воскресенье": time.Sunday, "жексенбі": time.Sunday,
}

type forwardDraft struct {
	Title    string `json:"title"`
	Date     string `json:"date,omitempty"`
	Time     string `json:"time,omitempty"`
	StartsAt string `json:"starts_at,omitempty"`
}

func parseForward(text string, now time.Time) forwardDraft {
	text = strings.TrimSpace(text)
	first, _, _ := strings.Cut(text, "\n")
	title := []rune(strings.Join(strings.Fields(first), " "))
	if len(title) > 120 {
		title = title[:120]
	}
	draft := forwardDraft{Title: string(title)}
	var days []string
	for _, match := range explicitDate.FindAllString(text, 2) {
		for _, layout := range []string{time.DateOnly, "2.1.2006", "2.1"} {
			date, err := time.ParseInLocation(layout, match, now.Location())
			if err != nil {
				continue
			}
			if layout == "2.1" {
				day, month := date.Day(), date.Month()
				date = time.Date(now.Year(), month, day, 0, 0, 0, 0, now.Location())
				if date.Day() != day || date.Month() != month {
					break
				}
			}
			days = append(days, date.Format(time.DateOnly))
			break
		}
	}
	for _, word := range strings.FieldsFunc(strings.ToLower(text), func(r rune) bool { return !unicode.IsLetter(r) }) {
		switch word {
		case "today", "сегодня", "бүгін":
			days = append(days, now.Format(time.DateOnly))
		case "tomorrow", "завтра", "ертең":
			days = append(days, now.AddDate(0, 0, 1).Format(time.DateOnly))
		default:
			if weekday, ok := weekdays[word]; ok {
				delta := (int(weekday) - int(now.Weekday()) + 7) % 7
				days = append(days, now.AddDate(0, 0, delta).Format(time.DateOnly))
			}
		}
	}
	if len(days) == 1 {
		draft.Date = days[0]
	}
	if matches := explicitTime.FindAllString(text, 2); len(matches) == 1 {
		if clock, err := time.Parse("15:04", matches[0]); err == nil {
			draft.Time = clock.Format("15:04")
		}
	}
	if draft.Date != "" && draft.Time != "" {
		const local = time.DateOnly + " 15:04"
		value := draft.Date + " " + draft.Time
		if at, err := time.ParseInLocation(local, value, now.Location()); err == nil && at.Format(local) == value {
			draft.StartsAt = at.Format(time.RFC3339)
		} else {
			draft.Time = ""
		}
	}
	return draft
}

// SaveForward receives only authenticated private Telegram updates from the bot.
func (s *Service) SaveForward(ctx context.Context, index *secure.LookupIndex, telegramID, updateID int64, text, lang string) (string, string, error) {
	if !s.Builtin() || telegramID <= 0 || updateID <= 0 || strings.TrimSpace(text) == "" || len(text) > 16*1024 {
		return "", lang, nil
	}
	owner := index.Of(strconv.FormatInt(telegramID, 10))
	var zone, status string
	err := s.pool.QueryRow(ctx, `SELECT coalesce(p.timezone,'Asia/Almaty'),coalesce(p.lang,$2),coalesce(u.status,'active')
	 FROM (SELECT $1::text lookup) v LEFT JOIN users u ON u.telegram_id_lookup=v.lookup
	 LEFT JOIN user_settings p ON p.user_id=u.id`, owner, lang).Scan(&zone, &lang, &status)
	if err != nil || status != "active" {
		return "", lang, err
	}
	location, err := time.LoadLocation(zone)
	if err != nil || zone == "Local" || zone == "" {
		location = time.UTC
	}
	draft := parseForward(text, time.Now().In(location))
	token, err := secure.NewToken(24)
	if err != nil {
		return "", lang, err
	}
	hash := secure.TokenHash(token)
	raw, err := json.Marshal(draft)
	if err != nil {
		return "", lang, err
	}
	sealed, err := s.content.Seal(raw, forwardAAD(owner, hash))
	if err != nil {
		return "", lang, err
	}
	result, err := s.pool.Exec(ctx, `INSERT INTO day_forward_drafts(owner_lookup,token_hash,telegram_update_id,draft_sealed,key_id,expires_at)
	 VALUES($1,$2,$3,$4,$5,now()+interval '24 hours')
	 ON CONFLICT(owner_lookup) DO UPDATE SET token_hash=excluded.token_hash,telegram_update_id=excluded.telegram_update_id,
	  draft_sealed=excluded.draft_sealed,key_id=excluded.key_id,event_id=NULL,expires_at=excluded.expires_at
	 WHERE (day_forward_drafts.expires_at<=now() OR day_forward_drafts.telegram_update_id<excluded.telegram_update_id)`,
		owner, hash, updateID, sealed.Ciphertext, sealed.KeyID)
	if err != nil || result.RowsAffected() == 0 {
		return "", lang, err
	}
	return forwardPrefix + token, lang, nil
}

func forwardAAD(owner, hash string) string {
	return "day_forward:" + owner + ":" + hash
}

func (h *Handler) forward(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	user, _ := auth.UserFrom(r.Context())
	token := r.PathValue("token")
	gone := httpapi.NotFound("Черновик больше недоступен")
	if !forwardToken.MatchString(token) || !h.service.Builtin() {
		httpapi.WriteError(w, gone)
		return
	}
	ctx := r.Context()
	hash := secure.TokenHash(token)
	if r.Method == http.MethodDelete {
		_, err := h.service.pool.Exec(ctx, `UPDATE day_forward_drafts d SET draft_sealed=NULL,key_id=NULL
		 FROM users u WHERE u.id=$1 AND u.telegram_id_lookup=d.owner_lookup AND d.token_hash=$2 AND d.event_id IS NULL`, user.ID, hash)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	var owner string
	var sealed secure.Sealed
	err := h.service.pool.QueryRow(ctx, `SELECT d.owner_lookup,d.draft_sealed,d.key_id FROM day_forward_drafts d
	 JOIN users u ON u.telegram_id_lookup=d.owner_lookup WHERE u.id=$1 AND d.token_hash=$2
	   AND d.expires_at>now() AND d.draft_sealed IS NOT NULL`, user.ID, hash).Scan(&owner, &sealed.Ciphertext, &sealed.KeyID)
	if errors.Is(err, pgx.ErrNoRows) {
		httpapi.WriteError(w, gone)
		return
	}
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	raw, err := h.service.content.Open(sealed, forwardAAD(owner, hash))
	if err != nil || !json.Valid(raw) {
		httpapi.WriteError(w, httpapi.Internal(errors.New("invalid forwarded draft")))
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, json.RawMessage(raw))
}

// CleanExpiredForwards is maintenance in the existing worker, in bounded batches.
func CleanExpiredForwards(ctx context.Context, pool *postgres.Pool) error {
	_, err := pool.Exec(ctx, `DELETE FROM day_forward_drafts WHERE owner_lookup IN
	 (SELECT owner_lookup FROM day_forward_drafts WHERE expires_at<=now()
	  ORDER BY expires_at,owner_lookup LIMIT 500 FOR UPDATE SKIP LOCKED)`)
	return err
}
