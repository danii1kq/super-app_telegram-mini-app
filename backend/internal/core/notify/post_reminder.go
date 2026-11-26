package notify

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/apps/art"
	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/social"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

const postReminderKind = "post.reminder"
const postReminderAge = 7 * 24 * time.Hour

// $1 is the viewer; r is the reminder. Use the same rules as the opened post.
const visibleReminder = `(
 (r.source='feed' AND EXISTS(SELECT 1 FROM social_posts p WHERE p.id=r.post_id AND ` + social.VisiblePostSQL + `))
 OR (r.source='art' AND EXISTS(SELECT 1 FROM art_posts p JOIN users u ON u.id=p.author_id
   WHERE p.id=r.post_id AND ` + art.VisiblePostSQL + `))
)`

type PostReminder struct {
	Source string    `json:"source"`
	PostID string    `json:"post_id"`
	DueAt  time.Time `json:"due_at"`
	Bot    bool      `json:"bot"`
}

func TodayNotifications(ctx context.Context, pool *postgres.Pool, userID int64, start, end time.Time) (int, []PostReminder, error) {
	var unread int
	var reminders []PostReminder
	err := pool.QueryRow(ctx, `SELECT `+activity.UnreadCountSQL+`, coalesce((
	 SELECT jsonb_agg(jsonb_build_object('source',source,'post_id',post_id::text,'due_at',due_at,'bot',bot)
	  ORDER BY overdue,position,id)
	 FROM (SELECT r.*, r.due_at<$4 AS overdue,
	   CASE WHEN r.due_at<$4 THEN -extract(epoch FROM r.due_at) ELSE extract(epoch FROM r.due_at) END AS position
	   FROM post_reminders r WHERE r.user_id=$1 AND r.due_at>=$2 AND r.due_at<$3 AND `+visibleReminder+`
	   ORDER BY overdue,position,r.id LIMIT 3) recent_reminders), '[]'::jsonb)`,
		userID, start.Add(-postReminderAge), end, start).Scan(&unread, &reminders)
	return unread, reminders, err
}

func RegisterPostReminders(mux *http.ServeMux, session *auth.Service, pool *postgres.Pool, delivery *secure.Cipher) {
	handle := session.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		user, _ := auth.UserFrom(r.Context())
		source := r.PathValue("source")
		postID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || postID <= 0 || (source != "feed" && source != "art") {
			httpapi.WriteError(w, httpapi.NotFound("Публикация не найдена"))
			return
		}
		ctx := r.Context()
		var body PostReminder
		if r.Method == http.MethodGet {
			body.Source, body.PostID = source, strconv.FormatInt(postID, 10)
			err = pool.QueryRow(ctx, `SELECT due_at,bot FROM post_reminders r
			 WHERE user_id=$1 AND source=$2 AND post_id=$3 AND `+visibleReminder, user.ID, source, postID).Scan(&body.DueAt, &body.Bot)
			switch {
			case errors.Is(err, pgx.ErrNoRows):
				httpapi.WriteJSON(w, http.StatusOK, map[string]any{"reminder": nil})
			case err != nil:
				httpapi.WriteError(w, httpapi.Internal(err))
			default:
				httpapi.WriteJSON(w, http.StatusOK, map[string]any{"reminder": body})
			}
			return
		}

		if r.Method == http.MethodPut {
			now := time.Now()
			if err := httpapi.DecodeJSON(w, r, &body, 1024); err != nil {
				httpapi.WriteError(w, err)
				return
			}
			body.DueAt = body.DueAt.UTC().Truncate(time.Second)
			if !body.DueAt.After(now) || body.DueAt.After(now.AddDate(1, 0, 0)) {
				httpapi.WriteError(w, httpapi.BadRequest("reminder_time", "Укажите время в ближайший год"))
				return
			}
		}
		if err := changePostReminder(ctx, pool, delivery, user.ID, source, postID, body.DueAt, body.Bot); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
		mux.Handle(method+" /api/v1/me/post-reminders/{source}/{id}", handle)
	}
}

func changePostReminder(ctx context.Context, pool *postgres.Pool, delivery *secure.Cipher, userID int64, source string, postID int64, due time.Time, bot bool) error {
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Serialize additions and the per-account limit, including the first reminder.
		var owner int64
		if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE`, userID).Scan(&owner); err != nil {
			return err
		}
		var id, version int64
		if due.IsZero() {
			err := tx.QueryRow(ctx, `DELETE FROM post_reminders WHERE user_id=$1 AND source=$2 AND post_id=$3
			 RETURNING id`, userID, source, postID).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
		} else {
			var visible bool
			if err := tx.QueryRow(ctx, `SELECT `+visibleReminder+` FROM (SELECT $2::text source,$3::bigint post_id) r`, userID, source, postID).Scan(&visible); err != nil {
				return err
			}
			if !visible {
				return httpapi.NotFound("Публикация не найдена")
			}
			if bot {
				var optedIn bool
				if err := tx.QueryRow(ctx, `SELECT bot_notifications_opt_in FROM user_settings WHERE user_id=$1`, userID).Scan(&optedIn); err != nil {
					return err
				}
				if !optedIn || delivery == nil {
					return httpapi.BadRequest("bot_opt_in", "Включите уведомления Telegram в настройках")
				}
			}
			if _, err := tx.Exec(ctx, `DELETE FROM post_reminders r WHERE r.user_id=$1
			  AND (r.due_at<$2 OR NOT `+visibleReminder+`)`, userID, time.Now().Add(-postReminderAge)); err != nil {
				return err
			}
			var previous time.Time
			var previousBot bool
			err := tx.QueryRow(ctx, `SELECT id,due_at,bot FROM post_reminders WHERE user_id=$1 AND source=$2 AND post_id=$3`,
				userID, source, postID).Scan(&id, &previous, &previousBot)
			switch {
			case errors.Is(err, pgx.ErrNoRows):
				var count int
				if err := tx.QueryRow(ctx, `SELECT count(*) FROM post_reminders WHERE user_id=$1`, userID).Scan(&count); err != nil {
					return err
				}
				if count >= 30 {
					return httpapi.BadRequest("reminder_limit", "Достигнут лимит в 30 напоминаний")
				}
				err = tx.QueryRow(ctx, `INSERT INTO post_reminders(user_id,source,post_id,due_at,bot)
				 VALUES($1,$2,$3,$4,$5) RETURNING id,version`, userID, source, postID, due, bot).Scan(&id, &version)
			case err != nil:
				return err
			case due.Equal(previous) && bot == previousBot:
				return nil
			default:
				err = tx.QueryRow(ctx, `UPDATE post_reminders SET due_at=$2,bot=$3,version=version+1 WHERE id=$1
				 RETURNING version`, id, due, bot).Scan(&version)
			}
			if err != nil {
				return err
			}
		}
		subject := "post-reminder:" + strconv.FormatInt(id, 10)
		_, err := tx.Exec(ctx, `UPDATE notification_delivery SET state='skipped',claim_token=NULL,lease_until=NULL
		 WHERE user_id=$1 AND subject=$2 AND kind=$3 AND state='pending'`, userID, subject, postReminderKind)
		if err != nil || !bot {
			return err
		}
		key := subject + ":" + strconv.FormatInt(version, 10)
		sealed, err := delivery.SealString(strconv.FormatInt(id, 10), postReminderAAD(userID, key))
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,
		 dedupe_key,subject,subject_version,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
			userID, postReminderKind, sealed.Ciphertext, sealed.KeyID, key, subject, version, due)
		return err
	})
	if err != nil {
		var response *httpapi.Error
		if errors.As(err, &response) {
			return response
		}
		return httpapi.Internal(err)
	}
	return nil
}

func postReminderAAD(userID int64, key string) string {
	return "post_reminder:" + strconv.FormatInt(userID, 10) + ":" + key
}

func (w *Worker) postReminder(ctx context.Context, item job, raw, lang string) (payload, error) {
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || item.version == nil {
		return payload{}, nil
	}
	var source, postID string
	err = w.pool.QueryRow(ctx, `SELECT r.source,r.post_id::text FROM post_reminders r JOIN users viewer ON viewer.id=r.user_id
	 WHERE r.user_id=$1 AND r.id=$2 AND r.version=$3 AND r.bot AND viewer.status='active'
	   AND r.due_at<=$4 AND r.due_at>$5
	   AND NOT EXISTS(SELECT 1 FROM user_restrictions b WHERE b.user_id=$1 AND b.kind='ban' AND b.revoked_at IS NULL
	     AND (b.expires_at IS NULL OR b.expires_at>now())) AND `+visibleReminder,
		item.userID, id, *item.version, w.now(), w.now().Add(-24*time.Hour)).Scan(&source, &postID)
	if errors.Is(err, pgx.ErrNoRows) {
		return payload{}, nil
	}
	if err != nil {
		return payload{}, err
	}
	body := payload{ButtonURL: telegram.DeepLink(w.miniAppURL, source+"_post_"+postID), Text: "Вы просили напомнить о публикации в SruNal.", ButtonText: "Открыть"}
	switch lang {
	case "kk":
		body.Text, body.ButtonText = "SruNal жазбасы туралы еске салу.", "Ашу"
	case "en":
		body.Text, body.ButtonText = "You set a reminder for a SruNal post.", "Open"
	}
	return body, nil
}
