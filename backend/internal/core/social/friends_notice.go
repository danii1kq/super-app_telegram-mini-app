package social

import (
	"context"
	"encoding/json"
	"strconv"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

// notice is the payload a friend notification carries.
//
// It names the person and the event only: a Telegram message sits on a lock
// screen, and the request itself is read in the app.
type notice struct {
	Text       string `json:"text"`
	ButtonURL  string `json:"button_url"`
	ButtonText string `json:"button_text"`
}

// SetDelivery gives the service the cipher the outbox payloads are sealed with.
// It is separate from the content key: the worker opens these, and it must not
// be able to read every private post.
func (s *Service) SetDelivery(cipher *secure.Cipher) { s.delivery = cipher }

// friendNoticeAAD binds a payload to its recipient and event.
func friendNoticeAAD(userID int64, dedupeKey string) string {
	return "friend_notice:" + strconv.FormatInt(userID, 10) + ":" + dedupeKey
}

// enqueueFriendNotice writes one outbox row inside the caller's transaction, so
// a rolled-back request never leaves a message behind.
//
// subject and version let the worker drop a message whose request was answered
// or cancelled while it waited in the queue.
func (s *Service) enqueueFriendNotice(ctx context.Context, tx pgx.Tx, userID int64, kind, dedupeKey, subject string, version int, body notice) error {
	if s.delivery == nil {
		// No delivery key configured: the request still works, it is just quiet.
		return nil
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	sealed, err := s.delivery.Seal(payload, friendNoticeAAD(userID, dedupeKey))
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx,
		`INSERT INTO notification_delivery (user_id, kind, payload_sealed, payload_key_id, dedupe_key, subject, subject_version)
		 VALUES ($1, $2, $3, $4, $5, nullif($6, ''), nullif($7, 0))
		 ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
		userID, kind, sealed.Ciphertext, sealed.KeyID, dedupeKey, subject, version,
	)
	return err
}

// notificationsEnabled reads the general switch. A missing settings row means
// defaults, which are on.
func (s *Service) notificationsEnabled(ctx context.Context, tx pgx.Tx, userID int64) (bool, error) {
	var enabled bool
	err := tx.QueryRow(ctx, `SELECT bot_notifications_opt_in FROM user_settings WHERE user_id = $1`, userID).Scan(&enabled)
	if err != nil {
		if err == pgx.ErrNoRows {
			return true, nil
		}
		return false, err
	}
	return enabled, nil
}

// notifyFriendRequest tells the recipient that someone wants to be friends.
//
// The message carries no accept/decline buttons: the action belongs in the app,
// where the request version is known and a stale button cannot accept a newer
// request. The button opens the requests screen.
func (s *Service) notifyFriendRequest(ctx context.Context, tx pgx.Tx, fromID, toID int64, version int) error {
	if err := activity.Record(ctx, tx, nil, toID, activity.FriendRequest, fromID, int64(version)); err != nil {
		return err
	}
	enabled, err := s.notificationsEnabled(ctx, tx, toID)
	if err != nil || !enabled {
		return err
	}
	var name string
	if err := tx.QueryRow(ctx, `SELECT public_name FROM users WHERE id = $1`, fromID).Scan(&name); err != nil {
		return err
	}
	low, high := pairOrder(fromID, toID)
	return s.enqueueFriendNotice(ctx, tx, toID, "friend.request",
		"friend_request:"+strconv.FormatInt(fromID, 10)+":"+strconv.FormatInt(toID, 10)+":"+strconv.Itoa(version),
		"friend:"+strconv.FormatInt(low, 10)+":"+strconv.FormatInt(high, 10), version,
		notice{
			Text:       name + " хочет добавить вас в друзья в SruNal. Откройте приложение, чтобы принять или отклонить.",
			ButtonURL:  "/friends/requests",
			ButtonText: "Открыть заявки",
		})
}

// notifyFriendAccepted tells the requester that the request was accepted.
func (s *Service) notifyFriendAccepted(ctx context.Context, tx pgx.Tx, accepterID, requesterID int64) error {
	enabled, err := s.notificationsEnabled(ctx, tx, requesterID)
	if err != nil || !enabled {
		return err
	}
	var name string
	if err := tx.QueryRow(ctx, `SELECT public_name FROM users WHERE id = $1`, accepterID).Scan(&name); err != nil {
		return err
	}
	return s.enqueueFriendNotice(ctx, tx, requesterID, "friend.accepted",
		"friend_accepted:"+strconv.FormatInt(accepterID, 10)+":"+strconv.FormatInt(requesterID, 10),
		"", 0,
		notice{
			Text:       name + " принял(а) заявку в друзья в SruNal.",
			ButtonURL:  "/friends",
			ButtonText: "Открыть друзей",
		})
}
