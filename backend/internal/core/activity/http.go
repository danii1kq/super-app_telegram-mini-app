package activity

import (
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/jackc/pgx/v5"
)

// UnreadCountSQL counts at most 100 rows for the viewer in $1.
const UnreadCountSQL = `(SELECT count(*) FROM (SELECT 1 FROM user_activity WHERE user_id=$1 AND read_at IS NULL LIMIT 100) recent)`

func Register(mux *http.ServeMux, session *auth.Service, pool *postgres.Pool) {
	h := handler{pool: pool}
	mux.Handle("GET /api/v1/me/activity", session.Middleware(http.HandlerFunc(h.list)))
	mux.Handle("GET /api/v1/me/activity/summary", session.Middleware(http.HandlerFunc(h.summary)))
	mux.Handle("POST /api/v1/me/activity/read-all", session.Middleware(http.HandlerFunc(h.readAll)))
	mux.Handle("POST /api/v1/me/activity/{id}/read", session.Middleware(http.HandlerFunc(h.read)))
}

type handler struct{ pool *postgres.Pool }

func (h handler) list(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	var before int64
	if raw := r.URL.Query().Get("before"); raw != "" {
		var err error
		before, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || before <= 0 {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_cursor", "Некорректный курсор"))
			return
		}
	}
	filter := ""
	if r.URL.Query().Get("unread") == "1" {
		filter = " AND read_at IS NULL"
	}
	rows, err := h.pool.Query(r.Context(), `SELECT id,kind,target_id,related_id,created_at,read_at
	 FROM user_activity WHERE user_id=$1 AND id < coalesce(nullif($2::bigint,0),9223372036854775807)`+filter+`
	 ORDER BY id DESC LIMIT 21`, user.ID, before)
	if err != nil {
		httpapi.WriteError(w, httpapi.Internal(err))
		return
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Entry, error) {
		var entry Entry
		err := row.Scan(&entry.ID, &entry.Kind, &entry.Target, &entry.Related, &entry.CreatedAt, &entry.ReadAt)
		return entry, err
	})
	if err != nil {
		httpapi.WriteError(w, httpapi.Internal(err))
		return
	}
	next := ""
	if len(items) > 20 {
		items = items[:20]
		next = strconv.FormatInt(items[19].ID, 10)
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next": next})
}

func (h handler) summary(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	var unread int
	var bot, activityBot, chatAvailable, newsBot bool
	var quietStart, quietEnd *int16
	var zone string
	err := h.pool.QueryRow(r.Context(), `SELECT `+UnreadCountSQL+`,
	 coalesce(s.bot_notifications_opt_in,false),coalesce(s.activity_bot_notifications,false),coalesce(s.bot_chat_available,true),s.news_subscribed_at IS NOT NULL,
	 s.activity_quiet_start,s.activity_quiet_end,coalesce(s.timezone,'Asia/Almaty')
	 FROM users u LEFT JOIN user_settings s ON u.id=s.user_id WHERE u.id=$1`, user.ID).Scan(&unread, &bot, &activityBot, &chatAvailable, &newsBot, &quietStart, &quietEnd, &zone)
	if err != nil {
		httpapi.WriteError(w, httpapi.Internal(err))
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"unread": unread, "bot_enabled": bot, "activity_bot_enabled": activityBot, "bot_chat_available": chatAvailable,
		"news_bot_enabled": newsBot,
		"quiet_hours":      map[string]any{"enabled": quietStart != nil && quietEnd != nil, "start": quietStart, "end": quietEnd, "timezone": zone}})
}

func (h handler) read(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID события"))
		return
	}
	result, err := h.pool.Exec(r.Context(), `UPDATE user_activity SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2`, id, user.ID)
	if err != nil {
		httpapi.WriteError(w, httpapi.Internal(err))
		return
	}
	if result.RowsAffected() == 0 {
		httpapi.WriteError(w, httpapi.NotFound("Событие не найдено"))
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h handler) readAll(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	if _, err := h.pool.Exec(r.Context(), `UPDATE user_activity SET read_at=now()
	 WHERE user_id=$1 AND read_at IS NULL`, user.ID); err != nil {
		httpapi.WriteError(w, httpapi.Internal(err))
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
