// Package activity stores private activity entries and queues optional bot notices.
package activity

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

const (
	FeedReply      = "feed_reply"
	ArtReply       = "art_reply"
	FriendRequest  = "friend_request"
	AppealDecision = "appeal_decision"
	DeliveryKind   = "activity.event"
)

type Entry struct {
	ID        int64      `json:"id,string"`
	Kind      string     `json:"kind"`
	Target    int64      `json:"target_id,string"`
	Related   int64      `json:"related_id,string"`
	CreatedAt time.Time  `json:"created_at"`
	ReadAt    *time.Time `json:"read_at"`
}

func DeliveryAAD(recipient int64, key string) string {
	return "activity_notice:" + strconv.FormatInt(recipient, 10) + ":" + key
}

// Record belongs to the same transaction as the action that caused it.
func Record(ctx context.Context, tx pgx.Tx, delivery *secure.Cipher, recipient int64, kind string, target, related int64) error {
	if recipient == 0 {
		return nil
	}
	var id int64
	var created time.Time
	err := tx.QueryRow(ctx, `INSERT INTO user_activity(user_id,kind,target_id,related_id)
	 VALUES($1,$2,$3,$4) ON CONFLICT (user_id,kind,target_id,related_id) DO NOTHING RETURNING id,created_at`,
		recipient, kind, target, related).Scan(&id, &created)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil || delivery == nil || kind == FriendRequest {
		return err
	}
	if IsReply(kind) {
		var zone string
		var start, end *int16
		err = tx.QueryRow(ctx, `SELECT timezone,activity_quiet_start,activity_quiet_end FROM user_settings
		 WHERE user_id=$1 AND bot_notifications_opt_in AND activity_bot_notifications`, recipient).Scan(&zone, &start, &end)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if until := QuietEnd(created, zone, start, end); !until.IsZero() {
			return QueueReplyDigest(ctx, tx, delivery, recipient, id, until)
		}
	}

	key := "activity:" + strconv.FormatInt(id, 10)
	sealed, err := delivery.SealString(strconv.FormatInt(id, 10), DeliveryAAD(recipient, key))
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,dedupe_key)
	 SELECT $1,$2,$3,$4,$5 FROM user_settings WHERE user_id=$1 AND bot_notifications_opt_in AND activity_bot_notifications
	 ON CONFLICT (user_id,dedupe_key) DO NOTHING`, recipient, DeliveryKind, sealed.Ciphertext, sealed.KeyID, key)
	return err
}
