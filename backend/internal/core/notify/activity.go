package notify

import (
	"context"
	"fmt"
	"strconv"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/apps/art"
	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/social"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

func (w *Worker) activityNotice(ctx context.Context, item job, raw, lang string) (payload, error) {
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return payload{}, err
	}
	var kind string
	var target, related int64
	var zone string
	var quietStart, quietEnd *int16
	if err = w.pool.QueryRow(ctx, `SELECT a.kind,a.target_id,a.related_id,s.timezone,s.activity_quiet_start,s.activity_quiet_end FROM user_activity a
	 JOIN user_settings s ON s.user_id=a.user_id JOIN users recipient ON recipient.id=a.user_id
	 WHERE a.id=$1 AND a.user_id=$2 AND a.read_at IS NULL AND recipient.status='active'
	   AND s.bot_notifications_opt_in AND s.activity_bot_notifications
	   AND (a.kind='appeal_decision' OR NOT EXISTS (SELECT 1 FROM user_restrictions r
	     WHERE r.user_id=recipient.id AND r.kind='ban' AND r.revoked_at IS NULL
	       AND (r.expires_at IS NULL OR r.expires_at>now())))`, id, item.userID).Scan(&kind, &target, &related, &zone, &quietStart, &quietEnd); err != nil {
		return payload{}, err
	}

	var visible bool
	var launch string
	switch kind {
	case activity.FeedReply:
		err = w.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM social_comments c JOIN social_posts p ON p.id=c.post_id
		 WHERE c.id=$2 AND c.post_id=$3 AND `+social.VisibleCommentSQL+` AND `+social.VisiblePostSQL+`)`,
			item.userID, target, related).Scan(&visible)
		launch = fmt.Sprintf("feed_comment_%d_%d", related, target)
	case activity.ArtReply:
		err = w.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_comments c JOIN users u ON u.id=c.author_id
		 WHERE c.id=$2 AND c.post_id=$3 AND `+art.VisibleCommentSQL+`
		   AND EXISTS(SELECT 1 FROM art_posts p JOIN users u ON u.id=p.author_id WHERE p.id=c.post_id AND `+art.VisiblePostSQL+`))`,
			item.userID, target, related).Scan(&visible)
		launch = fmt.Sprintf("art_comment_%d_%d", related, target)
	case activity.AppealDecision:
		err = w.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM moderation_appeals
		 WHERE id=$2 AND appellant_id=$1 AND resolved_at IS NOT NULL)`, item.userID, target).Scan(&visible)
		launch = fmt.Sprintf("moderation_appeal_%d", target)
	}
	if err != nil || !visible {
		return payload{}, err
	}
	if until := activity.QuietEnd(w.now(), zone, quietStart, quietEnd); activity.IsReply(kind) && !until.IsZero() {
		err := w.pool.InTx(ctx, func(tx pgx.Tx) error {
			result, err := tx.Exec(ctx, `UPDATE notification_delivery SET state='skipped',claim_token=NULL,lease_until=NULL
			 WHERE id=$1 AND claim_token=$2 AND state='pending'`, item.id, item.claimToken)
			if err != nil || result.RowsAffected() == 0 {
				return err
			}
			return activity.QueueReplyDigest(ctx, tx, w.delivery, item.userID, id, until)
		})
		return payload{}, err
	}
	body := payload{ButtonURL: telegram.DeepLink(w.miniAppURL, launch), Text: "В SruNal есть новое событие.", ButtonText: "Открыть"}
	switch lang {
	case "kk":
		body.Text, body.ButtonText = "SruNal қолданбасында жаңа оқиға бар.", "Ашу"
	case "en":
		body.Text, body.ButtonText = "There is new activity in SruNal.", "Open"
	}
	return body, nil
}

func (w *Worker) activityDigest(ctx context.Context, item job, lang string) (payload, error) {
	var zone string
	var start, end *int16
	err := w.pool.QueryRow(ctx, `SELECT s.timezone,s.activity_quiet_start,s.activity_quiet_end FROM user_settings s
	 JOIN users u ON u.id=s.user_id WHERE s.user_id=$1 AND s.bot_notifications_opt_in AND s.activity_bot_notifications
	 AND u.status='active' AND NOT EXISTS (SELECT 1 FROM user_restrictions r WHERE r.user_id=u.id AND r.kind='ban'
	  AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))`, item.userID).Scan(&zone, &start, &end)
	if err != nil {
		return payload{}, err
	}
	if until := activity.QuietEnd(w.now(), zone, start, end); !until.IsZero() {
		_, err = w.pool.Exec(ctx, `UPDATE notification_delivery
		 SET next_attempt_at=greatest(next_attempt_at,$3),lease_until=NULL,claim_token=NULL
		 WHERE id=$1 AND claim_token=$2 AND state='pending'`, item.id, item.claimToken, until)
		return payload{}, err
	}
	var unread bool
	err = w.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM user_activity a
	 WHERE a.user_id=$1 AND a.quiet_delivery_id=$2 AND a.read_at IS NULL AND (
	  (a.kind='feed_reply' AND EXISTS (SELECT 1 FROM social_comments c JOIN social_posts p ON p.id=c.post_id
	    WHERE c.id=a.target_id AND c.post_id=a.related_id AND `+social.VisibleCommentSQL+` AND `+social.VisiblePostSQL+`))
	  OR (a.kind='art_reply' AND EXISTS (SELECT 1 FROM art_comments c JOIN users u ON u.id=c.author_id
	    WHERE c.id=a.target_id AND c.post_id=a.related_id AND `+art.VisibleCommentSQL+`
	      AND EXISTS(SELECT 1 FROM art_posts p JOIN users u ON u.id=p.author_id WHERE p.id=c.post_id AND `+art.VisiblePostSQL+`)))))`,
		item.userID, item.id).Scan(&unread)
	if err != nil || !unread {
		return payload{}, err
	}
	body := payload{ButtonURL: telegram.DeepLink(w.miniAppURL, "activity_replies"), Text: "У вас есть непрочитанные ответы в SruNal.", ButtonText: "Открыть"}
	switch lang {
	case "kk":
		body.Text, body.ButtonText = "SruNal-да оқылмаған жауаптарыңыз бар.", "Ашу"
	case "en":
		body.Text, body.ButtonText = "You have unread replies in SruNal.", "Open"
	}
	return body, nil
}
