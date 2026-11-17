package social

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

// Friendship states as the viewer sees them.
const (
	RelationNone      = "none"
	RelationFriends   = "friends"
	RelationOutgoing  = "outgoing"
	RelationIncoming  = "incoming"
	RelationSelf      = "self"
	RelationBlocked   = "blocked"
	RelationRequested = "requested"
)

// Friend is one accepted friendship with the data the list needs.
type Friend struct {
	Person
	Since time.Time
}

// FriendRequest is a pending request with its direction and version.
type FriendRequest struct {
	ID        int64
	Person    Person
	Outgoing  bool
	Version   int
	CreatedAt time.Time
}

// Relation is the viewer's standing with another account.
type Relation struct {
	State   string
	Version int
	// RequestID is set when a pending request exists in either direction.
	RequestID int64
}

func pairOrder(a, b int64) (low, high int64) {
	if a < b {
		return a, b
	}
	return b, a
}

// blockedBetween reports whether either account blocked the other.
func (s *Service) blockedBetween(ctx context.Context, a, b int64) (bool, error) {
	var blocked bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM social_blocks
		                 WHERE (blocker_id = $1 AND blocked_id = $2)
		                    OR (blocker_id = $2 AND blocked_id = $1))`, a, b,
	).Scan(&blocked)
	return blocked, err
}

// Relation reports where the viewer stands with another account.
func (s *Service) Relation(ctx context.Context, viewerID, userID int64) (Relation, error) {
	if viewerID == userID {
		return Relation{State: RelationSelf}, nil
	}
	blocked, err := s.blockedBetween(ctx, viewerID, userID)
	if err != nil {
		return Relation{}, err
	}
	if blocked {
		return Relation{State: RelationBlocked}, nil
	}
	low, high := pairOrder(viewerID, userID)
	var requesterID int64
	var state string
	var version int
	var requestID int64
	err = s.pool.QueryRow(ctx,
		`SELECT id, requester_id, state, version FROM social_friend_requests
		  WHERE user_low = $1 AND user_high = $2`, low, high,
	).Scan(&requestID, &requesterID, &state, &version)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return Relation{}, err
	}
	if err == nil && state == "pending" {
		if requesterID == viewerID {
			return Relation{State: RelationOutgoing, Version: version, RequestID: requestID}, nil
		}
		return Relation{State: RelationIncoming, Version: version, RequestID: requestID}, nil
	}

	var friends bool
	if err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM social_friends WHERE user_low = $1 AND user_high = $2)`, low, high,
	).Scan(&friends); err != nil {
		return Relation{}, err
	}
	if friends {
		return Relation{State: RelationFriends}, nil
	}
	return Relation{State: RelationNone}, nil
}

// RequestFriend sends a request. A counter request is not consent: the second
// person still has to accept.
func (s *Service) RequestFriend(ctx context.Context, viewerID, userID int64) (Relation, error) {
	if viewerID == userID {
		return Relation{}, httpapi.BadRequest("self_request", "Нельзя добавить себя")
	}
	blocked, err := s.blockedBetween(ctx, viewerID, userID)
	if err != nil {
		return Relation{}, err
	}
	if blocked {
		return Relation{}, httpapi.Forbidden("Пользователь недоступен")
	}

	low, high := pairOrder(viewerID, userID)
	var relation Relation
	err = s.pool.InTx(ctx, func(tx pgx.Tx) error {
		// The target must be an active account.
		var active bool
		if err := tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM users WHERE id = $1 AND status = 'active')`, userID,
		).Scan(&active); err != nil {
			return err
		}
		if !active {
			return httpapi.NotFound("Пользователь не найден")
		}

		var existingID, requesterID int64
		var state string
		var version int
		err := tx.QueryRow(ctx,
			`SELECT id, requester_id, state, version FROM social_friend_requests
			  WHERE user_low = $1 AND user_high = $2 FOR UPDATE`, low, high,
		).Scan(&existingID, &requesterID, &state, &version)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			if err := tx.QueryRow(ctx,
				`INSERT INTO social_friend_requests (user_low, user_high, requester_id)
				 VALUES ($1, $2, $3) RETURNING id, version`, low, high, viewerID,
			).Scan(&existingID, &version); err != nil {
				return err
			}
			relation = Relation{State: RelationOutgoing, Version: version, RequestID: existingID}
			return s.notifyFriendRequest(ctx, tx, viewerID, userID, version)
		case err != nil:
			return err
		}

		if state == "pending" {
			if requesterID == viewerID {
				// Already asked: the same answer, not a second row.
				relation = Relation{State: RelationOutgoing, Version: version, RequestID: existingID}
				return nil
			}
			// The other person already asked. Asking back does not accept it.
			relation = Relation{State: RelationIncoming, Version: version, RequestID: existingID}
			return nil
		}

		// A declined or cancelled request can be sent again: the row is reused so
		// the unique pair stays unique, and the version moves forward so buttons
		// from the old message stop working.
		if err := tx.QueryRow(ctx,
			`UPDATE social_friend_requests
			    SET requester_id = $2, state = 'pending', version = version + 1, updated_at = now()
			  WHERE id = $1 RETURNING version`, existingID, viewerID,
		).Scan(&version); err != nil {
			return err
		}
		relation = Relation{State: RelationOutgoing, Version: version, RequestID: existingID}
		return s.notifyFriendRequest(ctx, tx, viewerID, userID, version)
	})
	if err != nil {
		return Relation{}, err
	}
	return relation, nil
}

// CancelFriendRequest withdraws the viewer's own pending request.
func (s *Service) CancelFriendRequest(ctx context.Context, viewerID, userID int64) error {
	low, high := pairOrder(viewerID, userID)
	tag, err := s.pool.Exec(ctx,
		`UPDATE social_friend_requests
		    SET state = 'cancelled', version = version + 1, updated_at = now()
		  WHERE user_low = $1 AND user_high = $2 AND state = 'pending' AND requester_id = $3`,
		low, high, viewerID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return httpapi.NotFound("Заявка не найдена")
	}
	return nil
}

// RespondFriendRequest accepts or declines a request addressed to the viewer.
//
// The version guards against a button from an older message: a request that was
// cancelled and sent again is a different request, and the old button must not
// accept it.
func (s *Service) RespondFriendRequest(ctx context.Context, viewerID, userID int64, accept bool, version int) (Relation, error) {
	low, high := pairOrder(viewerID, userID)
	nextState := "declined"
	if accept {
		nextState = "accepted"
	}

	var relation Relation
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var requestID, requesterID int64
		var state string
		var current int
		err := tx.QueryRow(ctx,
			`SELECT id, requester_id, state, version FROM social_friend_requests
			  WHERE user_low = $1 AND user_high = $2 FOR UPDATE`, low, high,
		).Scan(&requestID, &requesterID, &state, &current)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Заявка не найдена")
		}
		if err != nil {
			return err
		}
		if state == "accepted" {
			// Accepting twice is safe: the friendship already exists.
			relation = Relation{State: RelationFriends}
			return nil
		}
		if state != "pending" {
			return httpapi.Conflict("request_closed", "Заявка уже закрыта")
		}
		if requesterID == viewerID {
			return httpapi.Forbidden("Нельзя ответить на свою заявку")
		}
		if version > 0 && version != current {
			return httpapi.Conflict("request_changed", "Заявка изменилась")
		}

		if _, err := tx.Exec(ctx,
			`UPDATE social_friend_requests
			    SET state = $2, version = version + 1, updated_at = now() WHERE id = $1`,
			requestID, nextState,
		); err != nil {
			return err
		}
		if !accept {
			relation = Relation{State: RelationNone}
			return nil
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO social_friends (user_low, user_high) VALUES ($1, $2)
			 ON CONFLICT DO NOTHING`, low, high,
		); err != nil {
			return err
		}
		relation = Relation{State: RelationFriends}
		return s.notifyFriendAccepted(ctx, tx, viewerID, requesterID)
	})
	if err != nil {
		return Relation{}, err
	}
	return relation, nil
}

// RemoveFriend deletes an accepted friendship.
func (s *Service) RemoveFriend(ctx context.Context, viewerID, userID int64) error {
	low, high := pairOrder(viewerID, userID)
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`DELETE FROM social_friends WHERE user_low = $1 AND user_high = $2`, low, high)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpapi.NotFound("Дружба не найдена")
		}
		// The pair row is reset so the two can become friends again later.
		_, err = tx.Exec(ctx,
			`UPDATE social_friend_requests SET state = 'cancelled', version = version + 1, updated_at = now()
			  WHERE user_low = $1 AND user_high = $2 AND state = 'accepted'`, low, high)
		return err
	})
}

// Friends lists accepted friendships, most recent first, with a search filter.
func (s *Service) Friends(ctx context.Context, viewerID int64, query string, beforeID int64, limit int) ([]Friend, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.pool.Query(ctx,
		`SELECT other.id, other.public_name, coalesce(other.username, ''), f.created_at
		   FROM social_friends f
		   JOIN users other ON other.id = CASE WHEN f.user_low = $1 THEN f.user_high ELSE f.user_low END
		  WHERE (f.user_low = $1 OR f.user_high = $1)
		    AND other.status = 'active'
		    AND ($2 = '' OR other.public_name ILIKE '%' || $2 || '%'
		                  OR coalesce(other.username, '') ILIKE '%' || $2 || '%')
		    AND ($3::bigint = 0 OR other.id < $3)
		    AND NOT EXISTS (SELECT 1 FROM social_blocks b
		                     WHERE (b.blocker_id = $1 AND b.blocked_id = other.id)
		                        OR (b.blocker_id = other.id AND b.blocked_id = $1))
		  ORDER BY other.id DESC
		  LIMIT $4`, viewerID, query, beforeID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Friend, 0, limit)
	for rows.Next() {
		var friend Friend
		if err := rows.Scan(&friend.ID, &friend.PublicName, &friend.Username, &friend.Since); err != nil {
			return nil, err
		}
		out = append(out, friend)
	}
	return out, rows.Err()
}

// PersonFriends lists the friends of one account, for the profile screen.
//
// The owner always sees their own list. Anyone else sees it only when that
// person left friends_visible on; otherwise the count stays visible but the
// list is closed with a neutral message. A blocked pair sees nothing.
func (s *Service) PersonFriends(ctx context.Context, viewerID, ownerID int64) ([]Friend, bool, error) {
	var visible bool
	if err := s.pool.QueryRow(ctx,
		`SELECT coalesce((SELECT friends_visible FROM user_settings WHERE user_id=$1), true)
		    AND NOT EXISTS (SELECT 1 FROM social_blocks b
		                     WHERE (b.blocker_id=$2 AND b.blocked_id=$1)
		                        OR (b.blocker_id=$1 AND b.blocked_id=$2))`,
		ownerID, viewerID).Scan(&visible); err != nil {
		return nil, false, err
	}
	if viewerID == ownerID {
		visible = true
	}
	if !visible {
		return nil, false, nil
	}
	rows, err := s.pool.Query(ctx,
		`SELECT other.id, other.public_name, coalesce(other.username, ''), f.created_at
		   FROM social_friends f
		   JOIN users other ON other.id = CASE WHEN f.user_low = $1 THEN f.user_high ELSE f.user_low END
		  WHERE (f.user_low = $1 OR f.user_high = $1)
		    AND other.status = 'active'
		    AND NOT EXISTS (SELECT 1 FROM social_blocks b
		                     WHERE (b.blocker_id = $2 AND b.blocked_id = other.id)
		                        OR (b.blocker_id = other.id AND b.blocked_id = $2))
		  ORDER BY other.public_name
		  LIMIT 200`, ownerID, viewerID)
	if err != nil {
		return nil, true, err
	}
	defer rows.Close()
	out := make([]Friend, 0, 16)
	for rows.Next() {
		var friend Friend
		if err := rows.Scan(&friend.ID, &friend.PublicName, &friend.Username, &friend.Since); err != nil {
			return nil, true, err
		}
		out = append(out, friend)
	}
	return out, true, rows.Err()
}

// FriendRequests lists pending requests in one direction.
func (s *Service) FriendRequests(ctx context.Context, viewerID int64, outgoing bool, limit int) ([]FriendRequest, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	// Outgoing: the viewer asked. Incoming: the other person asked.
	condition := "r.requester_id <> $1"
	if outgoing {
		condition = "r.requester_id = $1"
	}
	rows, err := s.pool.Query(ctx,
		`SELECT r.id, other.id, other.public_name, coalesce(other.username, ''), r.version, r.created_at
		   FROM social_friend_requests r
		   JOIN users other ON other.id = CASE WHEN r.user_low = $1 THEN r.user_high ELSE r.user_low END
		  WHERE (r.user_low = $1 OR r.user_high = $1)
		    AND r.state = 'pending' AND `+condition+`
		    AND other.status = 'active'
		    AND NOT EXISTS (SELECT 1 FROM social_blocks b
		                     WHERE (b.blocker_id = $1 AND b.blocked_id = other.id)
		                        OR (b.blocker_id = other.id AND b.blocked_id = $1))
		  ORDER BY r.created_at DESC, r.id DESC
		  LIMIT $2`, viewerID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]FriendRequest, 0, limit)
	for rows.Next() {
		var item FriendRequest
		if err := rows.Scan(&item.ID, &item.Person.ID, &item.Person.PublicName,
			&item.Person.Username, &item.Version, &item.CreatedAt); err != nil {
			return nil, err
		}
		item.Outgoing = outgoing
		out = append(out, item)
	}
	return out, rows.Err()
}

// AreFriends reports whether two accounts are friends. Used by visibility
// checks so a restricted post reaches accepted friends only.
func (s *Service) AreFriends(ctx context.Context, a, b int64) (bool, error) {
	low, high := pairOrder(a, b)
	var friends bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM social_friends WHERE user_low = $1 AND user_high = $2)`,
		low, high,
	).Scan(&friends)
	return friends, err
}
