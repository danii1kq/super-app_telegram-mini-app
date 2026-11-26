package activity

import (
	"context"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/secure"
)

const DigestKind = "activity.reply_digest"

func IsReply(kind string) bool { return kind == FeedReply || kind == ArtReply }

// QuietEnd returns the end of the active daily interval in the profile time zone.
func QuietEnd(now time.Time, zone string, start, end *int16) time.Time {
	if start == nil || end == nil || *start == *end || zone == "" || zone == "Local" {
		return time.Time{}
	}
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return time.Time{}
	}
	day := now.In(loc)
	boundary := func(date time.Time, minute int16) time.Time {
		at := time.Date(date.Year(), date.Month(), date.Day(), int(minute/60), int(minute%60), 0, 0, loc)
		if diff := int(minute) - (at.Hour()*60 + at.Minute()); diff > 0 && at.Day() == date.Day() {
			// A daylight saving jump can normalize a missing wall time backwards.
			at = at.Add(time.Duration(diff) * time.Minute)
		}
		return at
	}
	startAt, endAt := boundary(day, *start), boundary(day, *end)
	if *start > *end {
		if now.Before(startAt) {
			startAt = boundary(day.AddDate(0, 0, -1), *start)
		} else {
			endAt = boundary(day.AddDate(0, 0, 1), *end)
		}
	}
	if !now.Before(startAt) && now.Before(endAt) {
		return endAt
	}
	return time.Time{}
}

// QueueReplyDigest groups unread replies using the same leased outbox as other deliveries.
func QueueReplyDigest(ctx context.Context, tx pgx.Tx, delivery *secure.Cipher, userID, activityID int64, end time.Time) error {
	key := "activity:quiet:" + strconv.FormatInt(activityID, 10)
	sealed, err := delivery.SealString("replies", DeliveryAAD(userID, key))
	if err != nil {
		return err
	}
	var digestID int64
	err = tx.QueryRow(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,dedupe_key,next_attempt_at)
	 VALUES($1,'activity.reply_digest',$2,$3,$4,$5)
	 ON CONFLICT(user_id) WHERE kind='activity.reply_digest' AND state='pending' DO UPDATE
	 SET next_attempt_at=greatest(notification_delivery.next_attempt_at,excluded.next_attempt_at)
	 RETURNING id`, userID, sealed.Ciphertext, sealed.KeyID, key, end).Scan(&digestID)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE user_activity SET quiet_delivery_id=$3 WHERE id=$1 AND user_id=$2`,
		activityID, userID, digestID)
	return err
}
