package notify

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/core/botnotice"
	"github.com/danii1kq/srunal/internal/platform/telegram"
	"github.com/jackc/pgx/v5"
)

const announcementKind = "srunal.announcement"

func (w *Worker) queueAnnouncements(ctx context.Context) error {
	return w.pool.InTx(ctx, func(tx pgx.Tx) error {
		var id, after int64
		var published time.Time
		err := tx.QueryRow(ctx, `SELECT id,fanout_after,published_at FROM announcements
		 WHERE NOT fanout_done ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id, &after, &published)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT s.user_id FROM user_settings s JOIN users u ON u.id=s.user_id
		 WHERE s.user_id>$1 AND s.news_subscribed_at<=$2 AND s.bot_notifications_opt_in AND u.status='active'
		 ORDER BY s.user_id LIMIT 100`, after, published)
		if err != nil {
			return err
		}
		recipients, err := pgx.CollectRows(rows, pgx.RowTo[int64])
		if err != nil {
			return err
		}
		subject := "announcement:" + strconv.FormatInt(id, 10)
		for _, userID := range recipients {
			if err := botnotice.Enqueue(ctx, tx, w.delivery, userID, announcementKind, subject, id, 1, published); err != nil {
				return err
			}
			after = userID
		}
		_, err = tx.Exec(ctx, `UPDATE announcements SET fanout_after=$2,fanout_done=$3 WHERE id=$1`, id, after, len(recipients) < 100)
		return err
	})
}

func (w *Worker) announcementNotice(ctx context.Context, item job, raw, lang string) (payload, error) {
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		return payload{}, nil
	}
	var title string
	err = w.pool.QueryRow(ctx, `SELECT a.title FROM announcements a JOIN user_settings s ON s.user_id=$1
	 WHERE a.id=$2 AND s.news_subscribed_at<=a.published_at AND s.bot_notifications_opt_in
	   AND a.published_at>now()-interval '7 days'`, item.userID, id).Scan(&title)
	if errors.Is(err, pgx.ErrNoRows) {
		return payload{}, nil
	}
	if err != nil {
		return payload{}, err
	}
	return payload{
		Text:       localized(lang, "Новость SruNal", "SruNal жаңалығы", "SruNal news") + "\n\n" + title,
		ButtonText: localized(lang, "Читать", "Оқу", "Read"),
		ButtonURL:  telegram.DeepLink(w.miniAppURL, "announcement_"+raw),
	}, nil
}
