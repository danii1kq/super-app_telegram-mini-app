package postgres

import (
	"context"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// LockSruZenOwner serializes changes to a user's chat and access in one transaction.
func LockSruZenOwner(ctx context.Context, tx pgx.Tx, ownerID int64) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('sruzen:'||$1::text,0))`, strconv.FormatInt(ownerID, 10))
	return err
}
