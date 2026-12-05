package pulse

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"
)

func TestTimeSlotValidation(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	valid := func(starts ...time.Time) []TimeSlotInput {
		out := make([]TimeSlotInput, len(starts))
		for i, start := range starts {
			out[i] = TimeSlotInput{StartsAt: start, EndsAt: start.Add(time.Hour)}
		}
		return out
	}
	for name, slots := range map[string][]TimeSlotInput{
		"one":       valid(now.Add(time.Hour)),
		"four":      valid(now.Add(time.Hour), now.Add(2*time.Hour), now.Add(3*time.Hour), now.Add(4*time.Hour)),
		"past":      valid(now.Add(-time.Hour), now.Add(time.Hour)),
		"too far":   valid(now.AddDate(0, 0, 31), now.Add(time.Hour)),
		"duplicate": valid(now.Add(time.Hour), now.Add(time.Hour)),
		"duration":  {{StartsAt: now.Add(time.Hour), EndsAt: now.Add(time.Hour)}, {StartsAt: now.Add(2 * time.Hour), EndsAt: now.Add(3 * time.Hour)}},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := normalizeTimeSlots(slots, now); err == nil {
				t.Fatal("accepted invalid slots")
			}
		})
	}
	if slots, err := normalizeTimeSlots(nil, now); err != nil || slots != nil {
		t.Fatalf("legacy status rejected: %#v %v", slots, err)
	}
}

func TestTimeVotesChangeCloseAndForeignSlot(t *testing.T) {
	s, ctx := pulseTestService(t)
	people := createTimeVoteUsers(t, ctx, s, 4)
	author, first, second, outsider := people[0], people[1], people[2], people[3]
	now := time.Now()
	status, err := s.CreateWithTimeSlots(ctx, author, "Choose a time", now.Add(time.Hour), Audience{Users: []int64{first, second}}, []TimeSlotInput{
		{StartsAt: now.Add(2 * time.Hour), EndsAt: now.Add(3 * time.Hour)},
		{StartsAt: now.Add(4 * time.Hour), EndsAt: now.Add(5 * time.Hour)},
		{StartsAt: now.Add(6 * time.Hour), EndsAt: now.Add(7 * time.Hour)},
	})
	if err != nil || !status.Slotted || len(status.Slots) != 3 {
		t.Fatalf("create slotted status: %+v %v", status, err)
	}
	other, err := s.CreateWithTimeSlots(ctx, author, "Other poll", now.Add(time.Hour), Audience{Users: []int64{first}}, []TimeSlotInput{
		{StartsAt: now.Add(8 * time.Hour), EndsAt: now.Add(9 * time.Hour)},
		{StartsAt: now.Add(10 * time.Hour), EndsAt: now.Add(11 * time.Hour)},
	})
	if err != nil {
		t.Fatal(err)
	}
	requirePulseError(t, s.ReplaceTimeVotes(ctx, first, status.ID, []int64{status.Slots[0].ID, other.Slots[0].ID}), http.StatusUnprocessableEntity)
	requirePulseError(t, s.ReplaceTimeVotes(ctx, outsider, status.ID, []int64{status.Slots[0].ID}), http.StatusNotFound)
	requirePulseError(t, s.Respond(ctx, first, status.ID), http.StatusConflict)
	actions, more, err := s.PendingActions(ctx, first)
	if err != nil || more || len(actions) != 2 || actions[0].Kind != "pulse_vote" {
		t.Fatalf("pending votes: %+v %v %v", actions, more, err)
	}
	if detail, err := s.ViewStatus(ctx, first, status.ID); err != nil || len(detail.Slots) != 3 {
		t.Fatalf("vote detail: %+v %v", detail, err)
	}
	_, err = s.ViewStatus(ctx, outsider, status.ID)
	requirePulseError(t, err, http.StatusNotFound)

	// Both voters replace their choices more than once. Counts must describe the
	// final state, not accumulate historical selections.
	for _, vote := range []struct {
		user int64
		ids  []int64
	}{
		{first, []int64{status.Slots[0].ID, status.Slots[1].ID}},
		{second, []int64{status.Slots[0].ID}},
		{first, []int64{status.Slots[1].ID, status.Slots[2].ID}},
		{second, []int64{status.Slots[1].ID, status.Slots[2].ID}},
		{first, []int64{status.Slots[2].ID}},
	} {
		if err := s.ReplaceTimeVotes(ctx, vote.user, status.ID, vote.ids); err != nil {
			t.Fatal(err)
		}
	}
	feed, err := s.Feed(ctx, first)
	actions, more, actionErr := s.PendingActions(ctx, first)
	if actionErr != nil || more || len(actions) != 1 || actions[0].ID != other.ID {
		t.Fatalf("answered vote in list: %+v %v %v", actions, more, actionErr)
	}
	if err != nil || len(feed) != 2 {
		t.Fatalf("voter feed: %+v %v", feed, err)
	}
	var current Status
	for _, item := range feed {
		if item.ID == status.ID {
			current = item
		}
	}
	if current.Responses != 2 || !current.Responded || len(current.Slots) != 3 {
		t.Fatalf("vote summary: %+v", current)
	}
	wantVotes := []int{0, 1, 2}
	wantMine := []bool{false, false, true}
	for i, slot := range current.Slots {
		if slot.Votes != wantVotes[i] || slot.Voted != wantMine[i] {
			t.Fatalf("slot %d after replacements: %+v", i, slot)
		}
	}
	if err := s.ReplaceTimeVotes(ctx, first, status.ID, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.ReplaceTimeVotes(ctx, first, status.ID, []int64{status.Slots[2].ID}); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(ctx, author, status.ID); err != nil {
		t.Fatal(err)
	}
	requirePulseError(t, s.ReplaceTimeVotes(ctx, first, status.ID, []int64{status.Slots[0].ID}), http.StatusConflict)
	requirePulseError(t, s.CancelResponse(ctx, first, status.ID), http.StatusConflict)
	if feed, err := s.Feed(ctx, first); err != nil || len(feed) != 1 || feed[0].ID != other.ID {
		t.Fatalf("closed voter feed: %+v %v", feed, err)
	}
	ownerFeed, err := s.Feed(ctx, author)
	if err != nil || len(ownerFeed) != 2 {
		t.Fatalf("closed organizer feed: %+v %v", ownerFeed, err)
	}
	for _, item := range ownerFeed {
		if item.ID == status.ID && (item.ClosedAt == nil || len(item.Slots) != 3) {
			t.Fatalf("closed organizer poll: %+v", item)
		}
	}
	if err := s.Close(ctx, author, status.ID); err != nil {
		t.Fatalf("idempotent close: %v", err)
	}
	if _, err := s.pool.Exec(ctx, `UPDATE pulse_statuses SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE id=$1`, status.ID); err != nil {
		t.Fatal(err)
	}
	if feed, err := s.Feed(ctx, author); err != nil || len(feed) != 1 || feed[0].ID != other.ID {
		t.Fatalf("expired organizer feed: %+v %v", feed, err)
	}
}

func TestFinalSlotMeetingIdempotenceAndInvitations(t *testing.T) {
	s, ctx := pulseTestService(t)
	people := createTimeVoteUsers(t, ctx, s, 5)
	author, first, second, otherSlot, uninvited := people[0], people[1], people[2], people[3], people[4]
	now := time.Now()
	status, err := s.CreateWithTimeSlots(ctx, author, "Final time", now.Add(30*time.Minute), Audience{Users: []int64{first, second, otherSlot}}, []TimeSlotInput{
		{StartsAt: now.Add(time.Hour), EndsAt: now.Add(2 * time.Hour)},
		{StartsAt: now.Add(3 * time.Hour), EndsAt: now.Add(4 * time.Hour)},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.ReplaceTimeVotes(ctx, first, status.ID, []int64{status.Slots[0].ID, status.Slots[1].ID}); err != nil {
		t.Fatal(err)
	}
	if err := s.ReplaceTimeVotes(ctx, second, status.ID, []int64{status.Slots[0].ID}); err != nil {
		t.Fatal(err)
	}
	if err := s.ReplaceTimeVotes(ctx, otherSlot, status.ID, []int64{status.Slots[1].ID}); err != nil {
		t.Fatal(err)
	}
	_, err = s.ScheduleMeeting(ctx, author, status.ID, MeetingPlan{Title: "Bypass", StartsAt: now.Add(time.Hour), EndsAt: now.Add(2 * time.Hour)})
	requirePulseError(t, err, http.StatusConflict)
	_, err = s.SelectFinalSlot(ctx, first, status.ID, status.Slots[0].ID)
	requirePulseError(t, err, http.StatusNotFound)
	_, err = s.SelectFinalSlot(ctx, author, status.ID, status.Slots[0].ID+999999)
	requirePulseError(t, err, http.StatusUnprocessableEntity)
	if err := s.Close(ctx, author, status.ID); err != nil {
		t.Fatal(err)
	}

	results := make(chan error, 2)
	for range 2 {
		go func() {
			meeting, err := s.SelectFinalSlot(ctx, author, status.ID, status.Slots[0].ID)
			if err == nil && (meeting.ID != status.ID || meeting.Title != "Final time" || !meeting.StartsAt.Equal(status.Slots[0].StartsAt)) {
				err = fmt.Errorf("unexpected final meeting: %+v", meeting)
			}
			results <- err
		}()
	}
	for range 2 {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	var meetings, finalSlots int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM pulse_meetings WHERE status_id=$1`, status.ID).Scan(&meetings); err != nil || meetings != 1 {
		t.Fatalf("meeting count: %d %v", meetings, err)
	}
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM pulse_statuses WHERE id=$1 AND final_slot_id=$2`, status.ID, status.Slots[0].ID).Scan(&finalSlots); err != nil || finalSlots != 1 {
		t.Fatalf("final slot: %d %v", finalSlots, err)
	}
	_, err = s.SelectFinalSlot(ctx, author, status.ID, status.Slots[1].ID)
	requirePulseError(t, err, http.StatusConflict)
	for _, id := range []int64{otherSlot, uninvited} {
		_, err := s.Meeting(ctx, id, status.ID)
		requirePulseError(t, err, http.StatusNotFound)
	}
	invitee, err := s.Meeting(ctx, first, status.ID)
	if err != nil || invitee.Attendance != "invited" {
		t.Fatalf("chosen-slot invitee: %+v %v", invitee, err)
	}
	if meetings, err := s.MeetingWindow(ctx, first, now, now.Add(24*time.Hour), false, 5); err != nil || len(meetings) != 0 {
		t.Fatalf("unconfirmed Today meeting: %+v %v", meetings, err)
	}
	if err := s.SetAttendance(ctx, first, status.ID, "going"); err != nil {
		t.Fatal(err)
	}
	if meetings, err := s.MeetingWindow(ctx, first, now, now.Add(24*time.Hour), false, 5); err != nil || len(meetings) != 1 {
		t.Fatalf("confirmed Today meeting: %+v %v", meetings, err)
	}
	if meetings, err := s.MeetingWindow(ctx, first, now, now.Add(24*time.Hour), true, 5); err != nil || len(meetings) != 0 {
		t.Fatalf("optional SruDay meeting before opt-in: %+v %v", meetings, err)
	}
	if err := s.SetCalendar(ctx, first, status.ID, true); err != nil {
		t.Fatal(err)
	}
	if meetings, err := s.MeetingWindow(ctx, first, now, now.Add(24*time.Hour), true, 5); err != nil || len(meetings) != 1 {
		t.Fatalf("optional SruDay meeting: %+v %v", meetings, err)
	}
	if _, err := s.pool.Exec(ctx, `UPDATE pulse_statuses SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE id=$1`, status.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SelectFinalSlot(ctx, author, status.ID, status.Slots[0].ID); err != nil {
		t.Fatalf("idempotent retry after expiry: %v", err)
	}

	fresh, err := s.CreateWithTimeSlots(ctx, author, "Expired before final", now.Add(time.Hour), Audience{Users: []int64{first}}, []TimeSlotInput{
		{StartsAt: now.Add(2 * time.Hour), EndsAt: now.Add(3 * time.Hour)},
		{StartsAt: now.Add(4 * time.Hour), EndsAt: now.Add(5 * time.Hour)},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.ReplaceTimeVotes(ctx, first, fresh.ID, []int64{fresh.Slots[0].ID}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `UPDATE pulse_statuses SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE id=$1`, fresh.ID); err != nil {
		t.Fatal(err)
	}
	_, err = s.SelectFinalSlot(ctx, author, fresh.ID, fresh.Slots[0].ID)
	requirePulseError(t, err, http.StatusConflict)
}

func createTimeVoteUsers(t *testing.T, ctx context.Context, s *Service, count int) []int64 {
	t.Helper()
	ids := make([]int64, count)
	for i := range ids {
		if err := s.pool.QueryRow(ctx, `INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name)
		 VALUES($1,''::bytea,'test',$1) RETURNING id`, fmt.Sprintf("time-vote-person-%d", i)).Scan(&ids[i]); err != nil {
			t.Fatal(err)
		}
	}
	return ids
}
