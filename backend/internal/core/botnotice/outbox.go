package botnotice

import (
	"context"
	"fmt"
	"time"

	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

func AAD(userID int64, key string) string {
	return fmt.Sprintf("bot_notice:%d:%s", userID, key)
}

func Enqueue(ctx context.Context, tx pgx.Tx, cipher *secure.Cipher, userID int64, kind, subject string, id int64, revision int, at time.Time) error {
	key := fmt.Sprintf("%s:%d:%d", kind, id, revision)
	sealed, err := cipher.SealString(fmt.Sprint(id), AAD(userID, key))
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO notification_delivery
	 (user_id,kind,subject,subject_version,dedupe_key,payload_sealed,payload_key_id,next_attempt_at)
	 VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (user_id,dedupe_key) DO NOTHING`,
		userID, kind, subject, revision, key, sealed.Ciphertext, sealed.KeyID, at)
	return err
}
