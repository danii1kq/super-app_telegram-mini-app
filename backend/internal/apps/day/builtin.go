package day

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

const nativeColumns = "id,details_sealed,key_id,starts_at,ends_at,all_day,version"

func nativeAAD(userID, eventID int64) string {
	return fmt.Sprintf("day_event:%d:user:%d", eventID, userID)
}

func (s *Service) readNative(userID int64, row pgx.Row) (Event, error) {
	var id int64
	var event Event
	var sealed secure.Sealed
	if err := row.Scan(&id, &sealed.Ciphertext, &sealed.KeyID, &event.StartsAt, &event.EndsAt, &event.AllDay, &event.Version); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return event, httpapi.NotFound("Событие не найдено")
		}
		return event, err
	}
	raw, err := s.content.OpenString(sealed, nativeAAD(userID, id))
	if err != nil {
		return event, err
	}
	var details CreateEventInput
	if err = json.Unmarshal([]byte(raw), &details); err != nil {
		return event, err
	}
	event.ID = strconv.FormatInt(id, 10)
	event.Title, event.Location, event.SourceRef, event.Editable = details.Title, details.Location, details.SourceRef, true
	if details.ReminderMinutes != nil {
		event.ReminderMinutes = *details.ReminderMinutes
	}
	return event, nil
}

func (s *Service) sealNative(userID, id int64, input CreateEventInput) (secure.Sealed, error) {
	raw, err := json.Marshal(input)
	if err != nil {
		return secure.Sealed{}, err
	}
	return s.content.SealString(string(raw), nativeAAD(userID, id))
}

func (s *Service) nativeWindow(ctx context.Context, userID int64, from, to time.Time, limit int) ([]Event, error) {
	var hasExceptions bool
	if err := s.pool.QueryRow(ctx, `SELECT to_regclass('day_event_exceptions') IS NOT NULL`).Scan(&hasExceptions); err != nil {
		return nil, err
	}
	exceptionFilter := ""
	if hasExceptions {
		exceptionFilter = " AND NOT EXISTS (SELECT 1 FROM day_event_exceptions x WHERE x.event_id=e.id)"
	}
	rows, err := s.pool.Query(ctx, `SELECT `+nativeColumns+` FROM day_events e WHERE e.user_id=$1 AND e.starts_at>=$2::timestamptz-interval '30 days' AND e.starts_at<$3 AND e.ends_at>$2`+exceptionFilter+`
	 ORDER BY e.starts_at,e.id LIMIT nullif($4::int,0)`, userID, from, to, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := []Event{}
	for rows.Next() {
		event, err := s.readNative(userID, rows)
		if err != nil {
			return nil, err
		}
		events = append(events, event)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var hasSeries bool
	if err := s.pool.QueryRow(ctx, `SELECT to_regclass('day_event_series') IS NOT NULL`).Scan(&hasSeries); err != nil {
		return nil, err
	}
	if hasSeries {
		series, err := s.nativeSeriesWindow(ctx, userID, from, to)
		if err != nil {
			return nil, err
		}
		events = append(events, series...)
	}
	return sortNativeEvents(events, limit), nil
}

func (s *Service) nativeCreate(ctx context.Context, userID int64, input CreateEventInput) (Event, error) {
	var event Event
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var owner, hash string
		if input.ForwardToken != "" {
			var existing *int64
			hash = secure.TokenHash(input.ForwardToken)
			err := tx.QueryRow(ctx, `SELECT d.owner_lookup,d.event_id FROM day_forward_drafts d
			 JOIN users u ON u.telegram_id_lookup=d.owner_lookup WHERE u.id=$1 AND d.token_hash=$2
			 AND d.expires_at>now() AND (d.draft_sealed IS NOT NULL OR d.event_id IS NOT NULL) FOR UPDATE OF d`,
				userID, hash).Scan(&owner, &existing)
			if errors.Is(err, pgx.ErrNoRows) {
				return httpapi.NotFound("Черновик больше недоступен")
			}
			if err != nil {
				return err
			}
			if existing != nil {
				event, err = s.readNative(userID, tx.QueryRow(ctx, `SELECT `+nativeColumns+` FROM day_events WHERE id=$1 AND user_id=$2`, *existing, userID))
				return err
			}
		}
		var id int64
		if err := tx.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('day_events','id'))`).Scan(&id); err != nil {
			return err
		}
		sealed, err := s.sealNative(userID, id, input)
		if err != nil {
			return err
		}
		event, err = s.readNative(userID, tx.QueryRow(ctx, `INSERT INTO day_events(id,user_id,details_sealed,key_id,starts_at,ends_at,all_day) OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING `+nativeColumns, id, userID, sealed.Ciphertext, sealed.KeyID, input.StartsAt, input.EndsAt, input.AllDay))
		if err != nil {
			return err
		}
		if owner != "" {
			if _, err := tx.Exec(ctx, `UPDATE day_forward_drafts SET event_id=$3,draft_sealed=NULL,key_id=NULL
			 WHERE owner_lookup=$1 AND token_hash=$2`, owner, hash, id); err != nil {
				return err
			}
		}
		return s.queueReminder(ctx, tx, userID, event)
	})
	return event, err
}

func (s *Service) nativeEvent(ctx context.Context, userID, id int64) (Event, error) {
	return s.readNative(userID, s.pool.QueryRow(ctx, `SELECT `+nativeColumns+` FROM day_events WHERE id=$1 AND user_id=$2`, id, userID))
}

func (s *Service) nativeUpdate(ctx context.Context, userID, id int64, version int, input CreateEventInput) (Event, error) {
	var event Event
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		current, err := s.readNative(userID, tx.QueryRow(ctx, `SELECT `+nativeColumns+` FROM day_events WHERE id=$1 AND user_id=$2 FOR UPDATE`, id, userID))
		if err != nil {
			return err
		}
		if current.Version != version {
			return httpapi.Conflict("day_event_changed", "Событие уже изменилось, обновите календарь")
		}
		input.SourceRef = current.SourceRef
		if input.ReminderMinutes == nil && current.ReminderMinutes != 0 {
			input.ReminderMinutes = &current.ReminderMinutes
		}
		sealed, err := s.sealNative(userID, id, input)
		if err != nil {
			return err
		}
		event, err = s.readNative(userID, tx.QueryRow(ctx, `UPDATE day_events SET details_sealed=$3,key_id=$4,starts_at=$5,ends_at=$6,all_day=$7,version=version+1
		 WHERE id=$1 AND user_id=$2 RETURNING `+nativeColumns, id, userID, sealed.Ciphertext, sealed.KeyID, input.StartsAt, input.EndsAt, input.AllDay))
		if err != nil {
			return err
		}
		return s.queueReminder(ctx, tx, userID, event)
	})
	return event, err
}
