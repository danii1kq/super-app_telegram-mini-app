package pulse

import (
	"context"
	"fmt"
	"time"

	"github.com/danii1kq/srunal/internal/core/botnotice"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/jackc/pgx/v5"
)

const (
	MeetingInvited   = "pulse.meeting_invited"
	MeetingMoved     = "pulse.meeting_moved"
	MeetingCancelled = "pulse.meeting_cancelled"
)

func (s *Service) queueMeetingNotices(ctx context.Context, tx pgx.Tx, id, organizer int64, revision int, kind string) error {
	rows, err := tx.Query(ctx, `SELECT r.user_id FROM pulse_meeting_members r
	 JOIN pulse_statuses p ON p.id=r.meeting_id JOIN users u ON u.id=r.user_id
	 WHERE p.id=$1 AND r.user_id<>$2 AND r.attendance<>'declined' AND u.status='active' AND `+meetingMemberVisible, id, organizer)
	if err != nil {
		return err
	}
	recipients, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return err
	}
	subject, now := fmt.Sprintf("pulse_meeting:%d", id), time.Now()
	for _, userID := range recipients {
		if err := botnotice.Enqueue(ctx, tx, s.delivery, userID, kind, subject, id, revision, now); err != nil {
			return err
		}
	}
	return nil
}

func MeetingNoticeCurrent(ctx context.Context, pool *postgres.Pool, userID, id, revision int64, kind string) (bool, error) {
	var current bool
	err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1`+meetingAccessSQL+`
	 AND m.status_id=$2 AND m.revision=$3 AND p.author_id<>$1
	 AND CASE WHEN $4 THEN m.cancelled_at IS NOT NULL AND m.ends_at>now()
	 ELSE m.cancelled_at IS NULL AND m.starts_at>now() AND member.attendance='invited' END)`,
		userID, id, revision, kind == MeetingCancelled).Scan(&current)
	return current, err
}
