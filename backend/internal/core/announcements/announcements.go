package announcements

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/moderation"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/jackc/pgx/v5"
)

type Entry struct {
	ID          int64     `json:"id,string"`
	Title       string    `json:"title"`
	Body        string    `json:"body"`
	PublishedAt time.Time `json:"published_at"`
}

type draft struct {
	RequestID string `json:"request_id"`
	Title     string `json:"title"`
	Body      string `json:"body"`
}

type handler struct{ pool *postgres.Pool }

var requestIDPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)

func Register(mux *http.ServeMux, pool *postgres.Pool, session *auth.Service, roles *moderation.Service) {
	h := handler{pool: pool}
	mux.Handle("GET /api/v1/announcements", session.Middleware(http.HandlerFunc(h.list)))
	mux.Handle("GET /api/v1/announcements/{id}", session.Middleware(http.HandlerFunc(h.detail)))
	mux.Handle("POST /api/v1/admin/announcements", roles.RequireRole(session, moderation.RoleAdmin, h.publish))
}

func (h handler) list(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	before, err := readID(r.URL.Query().Get("before"), true)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	rows, err := h.pool.Query(r.Context(), `SELECT id,title,body,published_at FROM announcements
	 WHERE ($1::bigint=0 OR id<$1) ORDER BY id DESC LIMIT 21`, before)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	entries, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Entry])
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	next := ""
	if len(entries) > 20 {
		entries = entries[:20]
		next = strconv.FormatInt(entries[19].ID, 10)
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": entries, "next": next})
}

func (h handler) detail(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	id, err := readID(r.PathValue("id"), false)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var item Entry
	err = h.pool.QueryRow(r.Context(), `SELECT id,title,body,published_at FROM announcements WHERE id=$1`, id).
		Scan(&item.ID, &item.Title, &item.Body, &item.PublishedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		err = httpapi.NotFound("Объявление не найдено")
	}
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, item)
}

func (h handler) publish(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	var input draft
	if err := httpapi.DecodeJSON(w, r, &input, 16<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	user, _ := auth.UserFrom(r.Context())
	item, err := h.save(r.Context(), user.ID, input)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, item)
}

func (h handler) save(ctx context.Context, admin int64, input draft) (Entry, error) {
	input.Title = strings.TrimSpace(input.Title)
	input.Body = strings.TrimSpace(strings.ReplaceAll(input.Body, "\r\n", "\n"))
	if !requestIDPattern.MatchString(input.RequestID) || !validText(input.Title, 120, false) || !validText(input.Body, 2000, true) {
		return Entry{}, httpapi.BadRequest("invalid_announcement", "Проверьте заголовок и текст объявления")
	}
	var item Entry
	err := h.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 AND role='admin' AND status='active' FOR SHARE`, admin).Scan(&admin); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return httpapi.Forbidden("Недостаточно прав")
			}
			return err
		}
		err := tx.QueryRow(ctx, `INSERT INTO announcements(author_id,request_id,title,body)
		 VALUES($1,$2,$3,$4) ON CONFLICT(request_id) DO NOTHING RETURNING id,title,body,published_at`,
			admin, input.RequestID, input.Title, input.Body).Scan(&item.ID, &item.Title, &item.Body, &item.PublishedAt)
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		err = tx.QueryRow(ctx, `SELECT id,title,body,published_at FROM announcements WHERE request_id=$1 AND author_id=$2`,
			input.RequestID, admin).Scan(&item.ID, &item.Title, &item.Body, &item.PublishedAt)
		if errors.Is(err, pgx.ErrNoRows) || err == nil && (item.Title != input.Title || item.Body != input.Body) {
			return httpapi.Conflict("announcement_request_changed", "Этот запрос уже использован")
		}
		return err
	})
	return item, err
}

func validText(value string, limit int, multiline bool) bool {
	return value != "" && utf8.RuneCountInString(value) <= limit && !strings.ContainsFunc(value, func(r rune) bool {
		return unicode.IsControl(r) && (!multiline || (r != '\n' && r != '\t'))
	})
}

func readID(raw string, allowEmpty bool) (int64, error) {
	if allowEmpty && raw == "" {
		return 0, nil
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		return 0, httpapi.NotFound("Объявление не найдено")
	}
	return id, nil
}
