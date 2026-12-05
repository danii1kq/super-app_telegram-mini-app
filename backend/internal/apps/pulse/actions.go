package pulse

import (
	"context"
	"time"

	"github.com/danii1kq/srunal/internal/platform/secure"
)

type PendingAction struct {
	ID       int64     `json:"id,string"`
	Kind     string    `json:"kind"`
	Title    string    `json:"title"`
	Deadline time.Time `json:"deadline"`
}

func (s *Service) PendingActions(ctx context.Context, userID int64) ([]PendingAction, bool, error) {
	rows, err := s.pool.Query(ctx, `SELECT m.status_id,'meeting' AS kind,m.title_sealed,m.key_id,m.starts_at AS deadline,p.author_id`+
		meetingAccessSQL+` AND member.attendance='invited' AND m.cancelled_at IS NULL AND m.starts_at>now()
		UNION ALL
		SELECT p.id,'pulse_vote',p.text_sealed,p.key_id,p.expires_at,p.author_id FROM pulse_statuses p
		WHERE p.author_id<>$1 AND p.expires_at>now() AND p.closed_at IS NULL AND p.final_slot_id IS NULL AND `+visibleStatusSQL+`
		AND EXISTS(SELECT 1 FROM pulse_time_slots slot WHERE slot.status_id=p.id AND slot.starts_at>now())
		AND NOT EXISTS(SELECT 1 FROM pulse_responses r WHERE r.status_id=p.id AND r.user_id=$1)
		ORDER BY deadline,1,kind LIMIT 6`, userID)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	actions := make([]PendingAction, 0, 5)
	for rows.Next() {
		if len(actions) == 5 {
			return actions, true, nil
		}
		var action PendingAction
		var sealed secure.Sealed
		var author int64
		if err := rows.Scan(&action.ID, &action.Kind, &sealed.Ciphertext, &sealed.KeyID, &action.Deadline, &author); err != nil {
			return nil, false, err
		}
		aad := statusAAD(action.ID, author)
		if action.Kind == "meeting" {
			aad = meetingAAD(action.ID)
		}
		action.Title, err = s.content.OpenString(sealed, aad)
		if err != nil {
			return nil, false, err
		}
		actions = append(actions, action)
	}
	return actions, false, rows.Err()
}
