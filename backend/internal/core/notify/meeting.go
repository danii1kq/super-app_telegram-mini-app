package notify

import (
	"context"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/apps/pulse"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

func (w *Worker) meetingNotice(ctx context.Context, item job, raw, lang string) (payload, error) {
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || item.version == nil {
		return payload{}, nil
	}
	current, err := pulse.MeetingNoticeCurrent(ctx, w.pool, item.userID, id, *item.version, item.kind)
	if err != nil || !current {
		return payload{}, err
	}
	body := payload{ButtonURL: telegram.DeepLink(w.miniAppURL, "pulse_meeting_"+raw), ButtonText: "Открыть"}
	switch item.kind {
	case pulse.MeetingInvited:
		body.Text = localized(lang, "Вас пригласили на встречу в SruPulse.", "Сізді SruPulse қолданбасында кездесуге шақырды.", "You have a meeting invitation in SruPulse.")
	case pulse.MeetingMoved:
		body.Text = localized(lang, "Встречу перенесли. Посмотрите новое время и подтвердите участие.", "Кездесу басқа уақытқа ауысты. Жаңа уақытты қарап, қатысуыңызды растаңыз.", "The meeting was rescheduled. Check the new time and confirm attendance.")
	case pulse.MeetingCancelled:
		body.Text = localized(lang, "Встречу в SruPulse отменили.", "SruPulse қолданбасындағы кездесу тоқтатылды.", "A meeting in SruPulse was cancelled.")
	}
	body.ButtonText = localized(lang, "Открыть", "Ашу", "Open")
	return body, nil
}

func localized(lang, ru, kk, en string) string {
	switch lang {
	case "kk":
		return kk
	case "en":
		return en
	default:
		return ru
	}
}

func (w *Worker) deferUntil(ctx context.Context, item job, until time.Time) error {
	_, err := w.pool.Exec(ctx, `UPDATE notification_delivery SET next_attempt_at=$2,lease_until=NULL,claim_token=NULL,last_error='quiet hours'
	 WHERE id=$1 AND claim_token=$3`, item.id, until, item.claimToken)
	return err
}
