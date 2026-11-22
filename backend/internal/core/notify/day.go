package notify

import (
	"context"
	"strconv"

	"github.com/danii1kq/srunal/internal/platform/telegram"
)

func (w *Worker) dayReminder(ctx context.Context, item job, raw, lang string) (payload, error) {
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 || item.version == nil {
		return payload{}, nil
	}
	var active bool
	err = w.pool.QueryRow(ctx, `SELECT EXISTS (
	 SELECT 1 FROM day_events e JOIN users u ON u.id=e.user_id
	 JOIN user_settings s ON s.user_id=u.id
	 WHERE e.id=$1 AND e.user_id=$2 AND e.version=$3 AND e.starts_at>$4 AND u.status='active'
	   AND s.bot_notifications_opt_in AND NOT EXISTS (
	     SELECT 1 FROM user_restrictions r WHERE r.user_id=u.id AND r.kind='ban' AND r.revoked_at IS NULL
	      AND (r.expires_at IS NULL OR r.expires_at>$4)
	   )
	)`, id, item.userID, *item.version, w.now()).Scan(&active)
	if err != nil || !active {
		return payload{}, err
	}
	body := payload{Text: "Скоро событие в календаре SruDay.", ButtonText: "Открыть календарь",
		ButtonURL: telegram.DeepLink(w.miniAppURL, "day_event_"+strconv.FormatInt(id, 10))}
	switch lang {
	case "kk":
		body.Text, body.ButtonText = "SruDay күнтізбесіндегі оқиға жақында басталады.", "Күнтізбені ашу"
	case "en":
		body.Text, body.ButtonText = "An event on your SruDay calendar starts soon.", "Open calendar"
	}
	return body, nil
}
