package pulse

import (
	"fmt"
	"net/http"
	"testing"
	"time"
)

func TestMeetingAudienceAndCalendarLifecycle(t *testing.T) {
	s, ctx := pulseTestService(t)
	people := make([]int64, 4)
	for i := range people {
		if err := s.pool.QueryRow(ctx, `INSERT INTO users(telegram_id_lookup,telegram_id_sealed,key_id,public_name)
		  VALUES($1,''::bytea,'test',$1) RETURNING id`, fmt.Sprintf("meeting-person-%d", i)).Scan(&people[i]); err != nil {
			t.Fatal(err)
		}
	}
	author, attendee, late, outsider := people[0], people[1], people[2], people[3]
	now := time.Now()
	status, err := s.Create(ctx, author, "Coffee?", now.Add(30*time.Minute), Audience{Users: []int64{attendee, late}})
	if err != nil {
		t.Fatal(err)
	}
	plan := MeetingPlan{Title: "Evening coffee", StartsAt: now.Add(time.Hour), EndsAt: now.Add(2 * time.Hour)}
	if _, err := s.ScheduleMeeting(ctx, author, status.ID, plan); err != nil {
		requirePulseError(t, err, http.StatusConflict)
	} else {
		t.Fatal("scheduled without a response")
	}
	if err := s.Respond(ctx, attendee, status.ID); err != nil {
		t.Fatal(err)
	}
	creates := make(chan error, 2)
	for range 2 {
		go func() {
			meeting, err := s.ScheduleMeeting(ctx, author, status.ID, plan)
			if err == nil && (meeting.ID != status.ID || meeting.Attendance != "going") {
				err = fmt.Errorf("unexpected meeting: %+v", meeting)
			}
			creates <- err
		}()
	}
	for range 2 {
		if err := <-creates; err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Respond(ctx, late, status.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(ctx, author, status.ID); err != nil {
		t.Fatal(err)
	}
	_, err = s.ScheduleMeeting(ctx, author, status.ID, plan)
	if err != nil {
		t.Fatalf("retry after closing source: %v", err)
	}
	for _, id := range []int64{late, outsider} {
		_, err = s.Meeting(ctx, id, status.ID)
		requirePulseError(t, err, http.StatusNotFound)
		requirePulseError(t, s.SetAttendance(ctx, id, status.ID, "going"), http.StatusNotFound)
	}
	viewer, err := s.Meeting(ctx, attendee, status.ID)
	if err != nil || viewer.Attendance != "invited" || viewer.Going != 1 || len(viewer.Members) != 0 {
		t.Fatalf("invitee detail: %+v %v", viewer, err)
	}
	actions, more, err := s.PendingActions(ctx, attendee)
	if err != nil || more || len(actions) != 1 || actions[0].ID != status.ID || actions[0].Kind != "meeting" || actions[0].Title != plan.Title {
		t.Fatalf("pending meeting: %+v %v %v", actions, more, err)
	}
	owner, err := s.Meeting(ctx, author, status.ID)
	if err != nil || len(owner.Members) != 1 || owner.Members[0].ID != attendee {
		t.Fatalf("organizer detail: %+v %v", owner, err)
	}
	feed, err := s.UpcomingMeetings(ctx, attendee)
	if err != nil || len(feed) != 1 || len(feed[0].Members) != 0 {
		t.Fatalf("upcoming meeting: %+v %v", feed, err)
	}
	requirePulseError(t, s.SetCalendar(ctx, attendee, status.ID, true), http.StatusConflict)
	for range 2 {
		if err := s.SetAttendance(ctx, attendee, status.ID, "going"); err != nil {
			t.Fatal(err)
		}
	}
	assertWindow := func(viewer int64, onlyCalendar bool, want int) {
		t.Helper()
		meeting, err := s.MeetingWindow(ctx, viewer, now, now.Add(24*time.Hour), onlyCalendar, 5)
		if err != nil || len(meeting) != want {
			t.Fatalf("window for %d (calendar=%v): %+v %v", viewer, onlyCalendar, meeting, err)
		}
	}
	assertWindow(attendee, false, 1)
	assertWindow(attendee, true, 0)
	for range 2 {
		if err := s.SetCalendar(ctx, attendee, status.ID, true); err != nil {
			t.Fatal(err)
		}
	}
	assertWindow(attendee, true, 1)
	if err := s.SetAttendance(ctx, attendee, status.ID, "declined"); err != nil {
		t.Fatal(err)
	}
	assertWindow(attendee, true, 0)
	assertWindow(attendee, false, 0)
	if err := s.SetAttendance(ctx, attendee, status.ID, "going"); err != nil {
		t.Fatal(err)
	}
	assertWindow(attendee, true, 0)
	if err := s.SetCalendar(ctx, attendee, status.ID, true); err != nil {
		t.Fatal(err)
	}
	move := MeetingChange{StartsAt: now.Add(3 * time.Hour), EndsAt: now.Add(4 * time.Hour), Revision: 1}
	requirePulseError(t, s.RescheduleMeeting(ctx, attendee, status.ID, move), http.StatusNotFound)
	for range 2 {
		if err := s.RescheduleMeeting(ctx, author, status.ID, move); err != nil {
			t.Fatal(err)
		}
	}
	assertWindow(attendee, true, 0)
	assertWindow(attendee, false, 0)
	requirePulseError(t, s.SetAttendance(ctx, attendee, status.ID, "going", 1), http.StatusConflict)
	move = MeetingChange{StartsAt: now.Add(5 * time.Hour), EndsAt: now.Add(6 * time.Hour), Revision: 2}
	if err := s.RescheduleMeeting(ctx, author, status.ID, move); err != nil {
		t.Fatal(err)
	}
	requirePulseError(t, s.SetAttendance(ctx, attendee, status.ID, "going", 2), http.StatusConflict)
	current, err := MeetingNoticeCurrent(ctx, s.pool, attendee, status.ID, 3, MeetingMoved)
	if err != nil || !current {
		t.Fatalf("current transfer notice: %v, %v", current, err)
	}
	var queued int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM notification_delivery WHERE user_id=$1 AND kind=$2`, attendee, MeetingMoved).Scan(&queued); err != nil || queued != 2 {
		t.Fatalf("deduplicated transfers: %d, %v", queued, err)
	}
	for range 2 {
		if err := s.SetAttendance(ctx, attendee, status.ID, "going", 3); err != nil {
			t.Fatal(err)
		}
	}
	assertWindow(attendee, true, 1)
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id,blocked_id) VALUES($1,$2)`, author, attendee); err != nil {
		t.Fatal(err)
	}
	_, err = s.Meeting(ctx, attendee, status.ID)
	requirePulseError(t, err, http.StatusNotFound)
	if current, err := MeetingNoticeCurrent(ctx, s.pool, attendee, status.ID, 3, MeetingMoved); err != nil || current {
		t.Fatalf("revoked notice access: %v, %v", current, err)
	}
	assertWindow(attendee, false, 0)
	requirePulseError(t, s.CancelMeeting(ctx, outsider, status.ID), http.StatusNotFound)
	for range 2 {
		if err := s.CancelMeeting(ctx, author, status.ID); err != nil {
			t.Fatal(err)
		}
	}
	assertWindow(author, false, 0)
	cancelled, err := s.Meeting(ctx, author, status.ID)
	if err != nil || cancelled.CancelledAt == nil {
		t.Fatalf("cancelled detail: %+v %v", cancelled, err)
	}
}
