package pulse

import (
	"context"
	"errors"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

// TimeSlotInput is a proposed meeting interval. A nil slice keeps the legacy
// Pulse status format; a non-empty slice must contain two or three slots.
type TimeSlotInput struct {
	StartsAt time.Time `json:"starts_at"`
	EndsAt   time.Time `json:"ends_at"`
}

type TimeSlot struct {
	ID       int64
	StartsAt time.Time
	EndsAt   time.Time
	Votes    int
	Voted    bool
}

func normalizeTimeSlots(inputs []TimeSlotInput, now time.Time) ([]TimeSlotInput, error) {
	if len(inputs) == 0 {
		return nil, nil
	}
	if len(inputs) < 2 || len(inputs) > 3 {
		return nil, httpapi.Validation(map[string]string{"time_slots": "Выберите два или три времени"}, "Проверьте предложенные времена")
	}
	out := make([]TimeSlotInput, len(inputs))
	seen := make(map[time.Time]struct{}, len(inputs))
	for i, input := range inputs {
		input.StartsAt = input.StartsAt.UTC().Truncate(time.Second)
		input.EndsAt = input.EndsAt.UTC().Truncate(time.Second)
		duration := input.EndsAt.Sub(input.StartsAt)
		if !input.StartsAt.After(now) || input.StartsAt.After(now.AddDate(0, 0, 30)) ||
			duration < time.Minute || duration > 24*time.Hour {
			return nil, httpapi.Validation(map[string]string{"time_slots": "Выберите будущее время в ближайшие 30 дней"}, "Проверьте предложенные времена")
		}
		if _, exists := seen[input.StartsAt]; exists {
			return nil, httpapi.Validation(map[string]string{"time_slots": "Времена не должны повторяться"}, "Проверьте предложенные времена")
		}
		seen[input.StartsAt] = struct{}{}
		out[i] = input
	}
	return out, nil
}

func (s *Service) insertTimeSlots(ctx context.Context, tx pgx.Tx, statusID int64, inputs []TimeSlotInput) ([]TimeSlot, error) {
	slots := make([]TimeSlot, 0, len(inputs))
	for position, input := range inputs {
		var slot TimeSlot
		if err := tx.QueryRow(ctx, `INSERT INTO pulse_time_slots(status_id,starts_at,ends_at,position)
		 VALUES($1,$2,$3,$4) RETURNING id,starts_at,ends_at`, statusID, input.StartsAt, input.EndsAt, position).
			Scan(&slot.ID, &slot.StartsAt, &slot.EndsAt); err != nil {
			return nil, err
		}
		slots = append(slots, slot)
	}
	return slots, nil
}

func (s *Service) loadTimeSlots(ctx context.Context, viewerID int64, status *Status) error {
	if !status.Slotted {
		return nil
	}
	rows, err := s.pool.Query(ctx, `SELECT slot.id,slot.starts_at,slot.ends_at,
	 (SELECT count(*) FROM pulse_time_votes vote WHERE vote.slot_id=slot.id),
	 EXISTS(SELECT 1 FROM pulse_time_votes vote WHERE vote.slot_id=slot.id AND vote.user_id=$1)
	 FROM pulse_time_slots slot WHERE slot.status_id=$2 ORDER BY slot.position,slot.id`, viewerID, status.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	status.Slots = make([]TimeSlot, 0, 3)
	for rows.Next() {
		var slot TimeSlot
		if err := rows.Scan(&slot.ID, &slot.StartsAt, &slot.EndsAt, &slot.Votes, &slot.Voted); err != nil {
			return err
		}
		status.Slots = append(status.Slots, slot)
	}
	return rows.Err()
}

// ReplaceTimeVotes atomically replaces all of a voter's choices. An empty set
// withdraws the voter, while the legacy pulse_responses row remains a unique
// voter marker for response counts and responder lists.
func (s *Service) ReplaceTimeVotes(ctx context.Context, viewerID, statusID int64, slotIDs []int64) error {
	if len(slotIDs) > 3 {
		return httpapi.Validation(map[string]string{"slot_ids": "Выберите не более трёх вариантов"}, "Проверьте выбранные времена")
	}
	seen := make(map[int64]struct{}, len(slotIDs))
	for _, id := range slotIDs {
		if id <= 0 {
			return httpapi.Validation(map[string]string{"slot_ids": "Некорректный вариант"}, "Проверьте выбранные времена")
		}
		if _, exists := seen[id]; exists {
			return httpapi.Validation(map[string]string{"slot_ids": "Варианты не должны повторяться"}, "Проверьте выбранные времена")
		}
		seen[id] = struct{}{}
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		authorID, expiresAt, closedAt, err := lockVisibleStatus(ctx, tx, viewerID, statusID)
		if err != nil {
			return err
		}
		if authorID == viewerID {
			return httpapi.BadRequest("own_status", "Нельзя откликнуться на свой статус")
		}
		if closedAt != nil || !expiresAt.After(time.Now()) {
			return httpapi.Conflict("status_closed", "Голосование уже завершено")
		}
		var slotted bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pulse_time_slots WHERE status_id=$1)`, statusID).Scan(&slotted); err != nil {
			return err
		}
		if !slotted {
			return httpapi.Conflict("time_slots_required", "Для этого статуса не предложены времена")
		}
		if len(slotIDs) > 0 {
			var count int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM pulse_time_slots
			 WHERE status_id=$1 AND id=ANY($2::bigint[])`, statusID, slotIDs).Scan(&count); err != nil {
				return err
			}
			if count != len(slotIDs) {
				return httpapi.Validation(map[string]string{"slot_ids": "Вариант не принадлежит этому опросу"}, "Проверьте выбранные времена")
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM pulse_time_votes vote USING pulse_time_slots slot
		 WHERE vote.slot_id=slot.id AND slot.status_id=$1 AND vote.user_id=$2`, statusID, viewerID); err != nil {
			return err
		}
		for _, slotID := range slotIDs {
			if _, err := tx.Exec(ctx, `INSERT INTO pulse_time_votes(slot_id,user_id) VALUES($1,$2)`, slotID, viewerID); err != nil {
				return err
			}
		}
		if len(slotIDs) == 0 {
			_, err = tx.Exec(ctx, `DELETE FROM pulse_responses WHERE status_id=$1 AND user_id=$2`, statusID, viewerID)
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO pulse_responses(status_id,user_id) VALUES($1,$2)
		 ON CONFLICT(status_id,user_id) DO NOTHING`, statusID, viewerID)
		return err
	})
}

// SelectFinalSlot chooses the meeting interval and delegates creation to the
// same ScheduleMeeting transaction used by legacy Pulse statuses.
func (s *Service) SelectFinalSlot(ctx context.Context, authorID, statusID, slotID int64) (Meeting, error) {
	if slotID <= 0 {
		return Meeting{}, httpapi.Validation(map[string]string{"slot_id": "Некорректный вариант"}, "Выберите время встречи")
	}
	return s.scheduleMeeting(ctx, authorID, statusID, MeetingPlan{}, &slotID)
}

func (s *Service) finalSlotPlan(ctx context.Context, tx pgx.Tx, statusID, slotID int64) (MeetingPlan, error) {
	var plan MeetingPlan
	var title string
	var sealed []byte
	var keyID string
	var authorID int64
	err := tx.QueryRow(ctx, `SELECT slot.starts_at,slot.ends_at,p.text_sealed,p.key_id,p.author_id
	 FROM pulse_time_slots slot JOIN pulse_statuses p ON p.id=slot.status_id
	 WHERE slot.id=$1 AND slot.status_id=$2`, slotID, statusID).
		Scan(&plan.StartsAt, &plan.EndsAt, &sealed, &keyID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		return plan, httpapi.Validation(map[string]string{"slot_id": "Вариант не принадлежит этому опросу"}, "Выберите время встречи")
	}
	if err != nil {
		return plan, err
	}
	title, err = s.content.OpenString(secureSealed(keyID, sealed), statusAAD(statusID, authorID))
	if err != nil {
		return plan, err
	}
	plan.Title = title
	return normalizeMeetingPlan(plan), nil
}

// secureSealed keeps the slot code independent of the representation used by
// the meeting reader while using the same authenticated content cipher.
func secureSealed(keyID string, ciphertext []byte) secure.Sealed {
	return secure.Sealed{KeyID: keyID, Ciphertext: ciphertext}
}
