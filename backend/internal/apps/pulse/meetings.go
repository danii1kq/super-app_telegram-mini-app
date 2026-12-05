package pulse

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

type Meeting struct {
	ID          int64                `json:"id,string"`
	Title       string               `json:"title"`
	StartsAt    time.Time            `json:"starts_at"`
	EndsAt      time.Time            `json:"ends_at"`
	CancelledAt *time.Time           `json:"cancelled_at,omitempty"`
	Mine        bool                 `json:"mine"`
	Attendance  string               `json:"attendance"`
	InCalendar  bool                 `json:"in_calendar"`
	Going       int                  `json:"going"`
	Revision    int                  `json:"revision"`
	Members     []MeetingParticipant `json:"members,omitempty"`
}

type MeetingParticipant struct {
	ID         int64  `json:"id,string"`
	Name       string `json:"public_name"`
	Attendance string `json:"attendance"`
}

type MeetingPlan struct {
	Title    string    `json:"title"`
	StartsAt time.Time `json:"starts_at"`
	EndsAt   time.Time `json:"ends_at"`
}

// Recheck each joined member against the source audience, including community membership.
const meetingMemberVisible = `NOT EXISTS(SELECT 1 FROM social_blocks b
 WHERE (b.blocker_id=p.author_id AND b.blocked_id=r.user_id)
    OR (b.blocker_id=r.user_id AND b.blocked_id=p.author_id))
 AND (r.user_id=p.author_id OR EXISTS (SELECT 1 FROM pulse_audience a
   WHERE a.status_id=p.id AND a.user_id=r.user_id)
   OR EXISTS (SELECT 1 FROM pulse_audience a JOIN social_members sm ON sm.community_id=a.community_id
     JOIN social_communities sc ON sc.id=a.community_id
     WHERE a.status_id=p.id AND sm.user_id=r.user_id AND sm.state='active' AND sc.state='active'))`

const meetingAccessSQL = ` FROM pulse_meeting_members member
 JOIN pulse_meetings m ON m.status_id=member.meeting_id JOIN pulse_statuses p ON p.id=m.status_id
 WHERE member.user_id=$1 AND ` + visibleStatusSQL

const meetingViewSQL = `SELECT m.status_id,m.title_sealed,m.key_id,m.starts_at,m.ends_at,m.cancelled_at,
 p.author_id=$1,member.attendance,member.in_calendar,m.revision,
 (SELECT count(*) FROM pulse_meeting_members r JOIN users u ON u.id=r.user_id
  WHERE r.meeting_id=m.status_id AND r.attendance='going' AND u.status='active' AND ` + meetingMemberVisible + `)` + meetingAccessSQL

func meetingAAD(id int64) string { return "pulse_meeting:" + itoa(id) }

func normalizeMeetingPlan(plan MeetingPlan) MeetingPlan {
	plan.Title = strings.TrimSpace(plan.Title)
	plan.StartsAt = plan.StartsAt.UTC().Truncate(time.Second)
	plan.EndsAt = plan.EndsAt.UTC().Truncate(time.Second)
	return plan
}

func validMeetingPlan(plan MeetingPlan, now time.Time) bool {
	duration := plan.EndsAt.Sub(plan.StartsAt)
	return plan.Title != "" && utf8.RuneCountInString(plan.Title) <= 200 &&
		plan.StartsAt.After(now) && !plan.StartsAt.After(now.AddDate(0, 0, 30)) &&
		duration >= time.Minute && duration <= 24*time.Hour
}

// ScheduleMeeting freezes the eligible responders at the instant of scheduling.
func (s *Service) ScheduleMeeting(ctx context.Context, authorID, statusID int64, plan MeetingPlan) (Meeting, error) {
	return s.scheduleMeeting(ctx, authorID, statusID, plan, nil)
}

func (s *Service) scheduleMeeting(ctx context.Context, authorID, statusID int64, plan MeetingPlan, finalSlotID *int64) (Meeting, error) {
	if finalSlotID == nil {
		plan = normalizeMeetingPlan(plan)
	}
	var meeting Meeting
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		author, expires, closed, err := lockVisibleStatus(ctx, tx, authorID, statusID)
		if err != nil {
			return err
		}
		if author != authorID {
			return httpapi.NotFound("Статус не найден")
		}
		if finalSlotID == nil {
			var slotted bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pulse_time_slots WHERE status_id=$1)`, statusID).Scan(&slotted); err != nil {
				return err
			}
			if slotted {
				return httpapi.Conflict("final_slot_required", "Выберите итоговое время из предложенных вариантов")
			}
		}
		now := time.Now()
		if finalSlotID != nil {
			plan, err = s.finalSlotPlan(ctx, tx, statusID, *finalSlotID)
			if err != nil {
				return err
			}
			var selected *int64
			if err := tx.QueryRow(ctx, `SELECT final_slot_id FROM pulse_statuses WHERE id=$1`, statusID).Scan(&selected); err != nil {
				return err
			}
			if selected != nil && *selected != *finalSlotID {
				return httpapi.Conflict("meeting_exists", "Другое время уже выбрано")
			}
		}
		existing, err := s.readMeeting(tx.QueryRow(ctx, meetingViewSQL+` AND m.status_id=$2`, authorID, statusID))
		if finalSlotID != nil && errors.Is(err, pgx.ErrNoRows) {
			var exists bool
			if checkErr := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pulse_meetings WHERE status_id=$1)`, statusID).Scan(&exists); checkErr != nil {
				return checkErr
			}
			if exists {
				return httpapi.NotFound("Встреча не найдена")
			}
		}
		if err == nil {
			if existing.Title == plan.Title && existing.StartsAt.Equal(plan.StartsAt) && existing.EndsAt.Equal(plan.EndsAt) {
				meeting = existing
				return nil
			}
			return httpapi.Conflict("meeting_exists", "Встреча уже назначена")
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if (closed != nil && finalSlotID == nil) || !expires.After(now) {
			return httpapi.Conflict("status_closed", "Статус уже завершён")
		}
		if !validMeetingPlan(plan, now) {
			return httpapi.Validation(nil, "Проверьте название и время встречи")
		}
		sealed, err := s.content.SealString(plan.Title, meetingAAD(statusID))
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO pulse_meetings(status_id,title_sealed,key_id,starts_at,ends_at)
		 VALUES ($1,$2,$3,$4,$5)`, statusID, sealed.Ciphertext, sealed.KeyID, plan.StartsAt, plan.EndsAt); err != nil {
			return err
		}
		inviteQuery := `INSERT INTO pulse_meeting_members(meeting_id,user_id)
		 SELECT p.id,r.user_id FROM pulse_statuses p JOIN pulse_responses r ON r.status_id=p.id
		 JOIN users u ON u.id=r.user_id WHERE p.id=$1 AND u.status='active' AND ` + meetingMemberVisible
		inviteArgs := []any{statusID}
		if finalSlotID != nil {
			inviteQuery += ` AND EXISTS(SELECT 1 FROM pulse_time_votes vote
			 WHERE vote.slot_id=$2 AND vote.user_id=r.user_id)`
			inviteArgs = append(inviteArgs, *finalSlotID)
		}
		inviteQuery += ` ORDER BY r.created_at,r.user_id LIMIT 101`
		invite, err := tx.Exec(ctx, inviteQuery, inviteArgs...)
		if err != nil {
			return err
		}
		if invite.RowsAffected() == 0 {
			return httpapi.Conflict("meeting_no_responses", "Нужен хотя бы один доступный отклик")
		}
		if invite.RowsAffected() > 100 {
			return httpapi.Conflict("meeting_audience_limit", "Для встречи доступно до 100 участников")
		}
		if _, err = tx.Exec(ctx, `INSERT INTO pulse_meeting_members(meeting_id,user_id,attendance) VALUES ($1,$2,'going')`, statusID, authorID); err != nil {
			return err
		}
		if finalSlotID != nil {
			if _, err = tx.Exec(ctx, `UPDATE pulse_statuses SET final_slot_id=$2 WHERE id=$1 AND final_slot_id IS NULL`, statusID, *finalSlotID); err != nil {
				return err
			}
		}
		meeting = Meeting{ID: statusID, Title: plan.Title, StartsAt: plan.StartsAt, EndsAt: plan.EndsAt, Mine: true, Attendance: "going", Going: 1, Revision: 1}
		return s.queueMeetingNotices(ctx, tx, statusID, authorID, 1, MeetingInvited)
	})
	return meeting, err
}

func (s *Service) readMeeting(row pgx.Row) (Meeting, error) {
	var meeting Meeting
	var sealed secure.Sealed
	err := row.Scan(&meeting.ID, &sealed.Ciphertext, &sealed.KeyID, &meeting.StartsAt, &meeting.EndsAt, &meeting.CancelledAt,
		&meeting.Mine, &meeting.Attendance, &meeting.InCalendar, &meeting.Revision, &meeting.Going)
	if err != nil {
		return meeting, err
	}
	meeting.Title, err = s.content.OpenString(sealed, meetingAAD(meeting.ID))
	return meeting, err
}

func (s *Service) Meeting(ctx context.Context, userID, id int64) (Meeting, error) {
	meeting, err := s.readMeeting(s.pool.QueryRow(ctx, meetingViewSQL+` AND m.status_id=$2`, userID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return meeting, httpapi.NotFound("Встреча не найдена")
	}
	if err != nil || !meeting.Mine {
		return meeting, err
	}
	rows, err := s.pool.Query(ctx, `SELECT r.user_id,u.public_name,r.attendance
	 FROM pulse_meeting_members r JOIN pulse_statuses p ON p.id=r.meeting_id JOIN users u ON u.id=r.user_id
	 WHERE p.id=$2 AND p.author_id=$1 AND r.user_id<>$1 AND u.status='active' AND `+meetingMemberVisible+`
	 ORDER BY r.user_id LIMIT 100`, userID, id)
	if err != nil {
		return meeting, err
	}
	meeting.Members, err = pgx.CollectRows(rows, pgx.RowToStructByPos[MeetingParticipant])
	return meeting, err
}

func (s *Service) UpcomingMeetings(ctx context.Context, viewerID int64) ([]Meeting, error) {
	return s.meetings(ctx, meetingViewSQL+` AND m.cancelled_at IS NULL AND m.starts_at>now()-interval '24 hours' AND m.ends_at>now()
	 ORDER BY m.starts_at,m.status_id LIMIT 20`, viewerID)
}

// MeetingWindow is shared by Today and the optional overlay in SruDay.
func (s *Service) MeetingWindow(ctx context.Context, viewerID int64, from, to time.Time, calendarOnly bool, limit int) ([]Meeting, error) {
	return s.meetings(ctx, `SELECT m.status_id,m.title_sealed,m.key_id,m.starts_at,m.ends_at,m.cancelled_at,
	 p.author_id=$1,member.attendance,member.in_calendar,m.revision,0`+meetingAccessSQL+` AND m.cancelled_at IS NULL AND member.attendance='going'
	 AND (NOT $4 OR member.in_calendar) AND m.starts_at>$2::timestamptz-interval '24 hours' AND m.starts_at<$3 AND m.ends_at>$2
	 ORDER BY m.starts_at,m.status_id LIMIT $5`, viewerID, from, to, calendarOnly, limit)
}

func (s *Service) meetings(ctx context.Context, query string, args ...any) ([]Meeting, error) {
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Meeting, 0)
	for rows.Next() {
		meeting, err := s.readMeeting(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, meeting)
	}
	return out, rows.Err()
}

func (s *Service) changeMeeting(ctx context.Context, viewerID, id int64, change func(pgx.Tx, Meeting) error) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var locked int64
		err := tx.QueryRow(ctx, `SELECT m.status_id`+meetingAccessSQL+` AND m.status_id=$2 FOR UPDATE OF m`, viewerID, id).Scan(&locked)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Встреча не найдена")
		}
		if err != nil {
			return err
		}
		// Read the member after acquiring the meeting lock. A concurrent transfer
		// may have updated the member while the locking statement was waiting.
		meeting, err := s.readMeeting(tx.QueryRow(ctx, meetingViewSQL+` AND m.status_id=$2`, viewerID, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Встреча не найдена")
		}
		if err != nil {
			return err
		}
		return change(tx, meeting)
	})
}

func (s *Service) SetAttendance(ctx context.Context, viewerID, id int64, state string, revision ...int) error {
	if state != "going" && state != "declined" {
		return httpapi.BadRequest("meeting_invalid_attendance", "Выберите ответ на приглашение")
	}
	return s.changeMeeting(ctx, viewerID, id, func(tx pgx.Tx, m Meeting) error {
		if m.Mine {
			return httpapi.Forbidden("Организатор может отменить встречу")
		}
		expected := 0
		if len(revision) > 0 {
			expected = revision[0]
		}
		if expected != m.Revision && (expected != 0 || m.Revision != 1) {
			return meetingChanged()
		}
		if m.Attendance == state {
			return nil
		}
		if m.CancelledAt != nil || !m.StartsAt.After(time.Now()) {
			return httpapi.Conflict("meeting_closed", "Ответы на приглашение закрыты")
		}
		_, err := tx.Exec(ctx, `UPDATE pulse_meeting_members SET attendance=$3,
		 in_calendar=(in_calendar OR restore_to_calendar) AND $3='going',restore_to_calendar=false
		 WHERE meeting_id=$1 AND user_id=$2`, id, viewerID, state)
		return err
	})
}

func (s *Service) SetCalendar(ctx context.Context, viewerID, id int64, enabled bool) error {
	return s.changeMeeting(ctx, viewerID, id, func(tx pgx.Tx, m Meeting) error {
		if enabled && (m.CancelledAt != nil || m.Attendance != "going") {
			return httpapi.Conflict("meeting_not_attending", "Сначала подтвердите участие")
		}
		_, err := tx.Exec(ctx, `UPDATE pulse_meeting_members SET in_calendar=$3
		 WHERE meeting_id=$1 AND user_id=$2 AND in_calendar<>$3`, id, viewerID, enabled)
		return err
	})
}

func (s *Service) CancelMeeting(ctx context.Context, viewerID, id int64) error {
	return s.changeMeeting(ctx, viewerID, id, func(tx pgx.Tx, m Meeting) error {
		if !m.Mine {
			return httpapi.NotFound("Встреча не найдена")
		}
		if m.CancelledAt != nil {
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE pulse_meetings SET cancelled_at=clock_timestamp(),revision=revision+1 WHERE status_id=$1`, id); err != nil {
			return err
		}
		if !m.EndsAt.After(time.Now()) {
			return nil
		}
		return s.queueMeetingNotices(ctx, tx, id, viewerID, m.Revision+1, MeetingCancelled)
	})
}

type MeetingChange struct {
	StartsAt time.Time `json:"starts_at"`
	EndsAt   time.Time `json:"ends_at"`
	Revision int       `json:"revision"`
}

func meetingChanged() error {
	return httpapi.Conflict("meeting_changed", "Время встречи обновилось. Проверьте новое приглашение")
}

func (s *Service) RescheduleMeeting(ctx context.Context, viewerID, id int64, input MeetingChange) error {
	return s.changeMeeting(ctx, viewerID, id, func(tx pgx.Tx, m Meeting) error {
		if !m.Mine {
			return httpapi.NotFound("Встреча не найдена")
		}
		now := time.Now()
		if m.CancelledAt != nil {
			return httpapi.Conflict("meeting_closed", "Встреча отменена")
		}
		plan := normalizeMeetingPlan(MeetingPlan{Title: m.Title, StartsAt: input.StartsAt, EndsAt: input.EndsAt})
		sameTime := plan.StartsAt.Equal(m.StartsAt) && plan.EndsAt.Equal(m.EndsAt)
		if sameTime && input.Revision > 0 && (input.Revision == m.Revision || input.Revision+1 == m.Revision) {
			return nil
		}
		if input.Revision != m.Revision {
			return meetingChanged()
		}
		if !m.StartsAt.After(now) {
			return httpapi.Conflict("meeting_closed", "Встреча уже началась")
		}
		if !validMeetingPlan(plan, now) {
			return httpapi.Validation(nil, "Проверьте время встречи")
		}
		if _, err := tx.Exec(ctx, `UPDATE pulse_meetings SET starts_at=$2,ends_at=$3,revision=revision+1 WHERE status_id=$1`, id, plan.StartsAt, plan.EndsAt); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE pulse_meeting_members SET restore_to_calendar=(in_calendar OR restore_to_calendar),
		 in_calendar=false,attendance='invited' WHERE meeting_id=$1 AND user_id<>$2 AND attendance<>'declined'`, id, viewerID); err != nil {
			return err
		}
		return s.queueMeetingNotices(ctx, tx, id, viewerID, m.Revision+1, MeetingMoved)
	})
}
