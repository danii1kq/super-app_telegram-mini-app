package notify

import (
	"context"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/core/social"
	"github.com/danii1kq/srunal/internal/platform/telegram"
	"github.com/jackc/pgx/v5"
)

func (w *Worker) pollNotice(ctx context.Context, item job, raw, lang string) (payload, error) {
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return payload{}, nil
	}
	current, err := social.PollNoticeCurrent(ctx, w.pool, item.userID, id)
	if err != nil || !current {
		return payload{}, err
	}
	return payload{
		Text:       localized(lang, "Опрос, в котором вы голосовали, завершён.", "Сіз дауыс берген сауалнама аяқталды.", "A poll you voted in has closed."),
		ButtonText: localized(lang, "Посмотреть итоги", "Нәтижелерді көру", "See results"),
		ButtonURL:  telegram.DeepLink(w.miniAppURL, "feed_post_"+raw),
	}, nil
}

func (w *Worker) backfillPollNotices(ctx context.Context) (bool, error) {
	var done bool
	err := w.pool.InTx(ctx, func(tx pgx.Tx) error {
		var cutoff time.Time
		var postID, userID int64
		if err := tx.QueryRow(ctx, `SELECT cutover,last_post_id,last_user_id,finished FROM poll_notice_backfill FOR UPDATE`).
			Scan(&cutoff, &postID, &userID, &done); err != nil || done {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT b.post_id,b.user_id,p.closes_at FROM social_poll_ballots b
		 JOIN social_post_polls p ON p.post_id=b.post_id
		 WHERE p.closes_at>$1 AND (b.post_id,b.user_id)>($2,$3)
		 ORDER BY b.post_id,b.user_id LIMIT 100`, cutoff, postID, userID)
		if err != nil {
			return err
		}
		type previousVote struct {
			PostID, UserID int64
			ClosesAt       time.Time
		}
		votes, err := pgx.CollectRows(rows, pgx.RowToStructByPos[previousVote])
		if err != nil {
			return err
		}
		for _, vote := range votes {
			if err := social.QueuePollClosed(ctx, tx, w.delivery, vote.UserID, vote.PostID, vote.ClosesAt); err != nil {
				return err
			}
			postID, userID = vote.PostID, vote.UserID
		}
		done = len(votes) < 100
		_, err = tx.Exec(ctx, `UPDATE poll_notice_backfill SET last_post_id=$1,last_user_id=$2,finished=$3`, postID, userID, done)
		return err
	})
	return done && err == nil, err
}
