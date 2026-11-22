package notify

import (
	"context"
	"fmt"
	"strconv"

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
	if err = w.pool.QueryRow(ctx, `SELECT a.kind,a.target_id,a.related_id FROM user_activity a
	 JOIN user_settings s ON s.user_id=a.user_id JOIN users recipient ON recipient.id=a.user_id
	 WHERE a.id=$1 AND a.user_id=$2 AND a.read_at IS NULL AND recipient.status='active'
	   AND s.bot_notifications_opt_in AND s.activity_bot_notifications
	   AND (a.kind='appeal_decision' OR NOT EXISTS (SELECT 1 FROM user_restrictions r
	     WHERE r.user_id=recipient.id AND r.kind='ban' AND r.revoked_at IS NULL
	       AND (r.expires_at IS NULL OR r.expires_at>now())))`, id, item.userID).Scan(&kind, &target, &related); err != nil {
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
	body := payload{ButtonURL: telegram.DeepLink(w.miniAppURL, launch), Text: "В SruNal есть новое событие.", ButtonText: "Открыть"}
	switch lang {
	case "kk":
		body.Text, body.ButtonText = "SruNal қолданбасында жаңа оқиға бар.", "Ашу"
	case "en":
		body.Text, body.ButtonText = "There is new activity in SruNal.", "Open"
	}
	return body, nil
}
