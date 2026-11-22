package day

import (
	"context"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

const ReminderKind = "day.reminder"

func ReminderAAD(userID int64, key string) string {
	return "day_notice:" + strconv.FormatInt(userID, 10) + ":" + key
}

func (s *Service) queueReminder(ctx context.Context, tx pgx.Tx, userID int64, event Event) error {
	if s.delivery == nil {
		return nil
	}
	subject := "day:" + event.ID
	due := event.StartsAt.Add(-time.Duration(event.ReminderMinutes) * time.Minute)
	key := ""
	if event.ReminderMinutes > 0 && event.StartsAt.After(time.Now()) {
		key = subject + ":" + strconv.FormatInt(due.Unix(), 10)
	}
	if key == "" && event.Version == 1 {
		return nil
	}
	_, err := tx.Exec(ctx, `UPDATE notification_delivery SET state='skipped',last_error='day_schedule_changed',claim_token=NULL,lease_until=NULL
	 WHERE user_id=$1 AND subject=$2 AND kind=$3 AND state='pending' AND dedupe_key<>$4`, userID, subject, ReminderKind, key)
	if err != nil || key == "" {
		return err
	}
	sealed, err := s.delivery.SealString(event.ID, ReminderAAD(userID, key))
	if err != nil {
		return err
	}
	// Editing an event at the same time does not resend a delivered reminder.
	_, err = tx.Exec(ctx, `INSERT INTO notification_delivery
	 (user_id,kind,payload_sealed,payload_key_id,dedupe_key,subject,subject_version,next_attempt_at)
	 VALUES($1,$2,$3,$4,$5,$6,$7,greatest(now(),$8::timestamptz))
	 ON CONFLICT (user_id,dedupe_key) DO UPDATE SET state='pending',subject_version=excluded.subject_version,
	 next_attempt_at=CASE WHEN notification_delivery.state='skipped' THEN excluded.next_attempt_at ELSE notification_delivery.next_attempt_at END,
	 last_error=NULL,claim_token=NULL,lease_until=NULL
	 WHERE notification_delivery.state='pending'
	  OR (notification_delivery.state='skipped' AND notification_delivery.last_error='day_schedule_changed')`,
		userID, ReminderKind, sealed.Ciphertext, sealed.KeyID, key, subject, event.Version, due)
	return err
}
