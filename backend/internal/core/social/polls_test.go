package social

import (
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func TestPollPrivacyVotingAndAtomicPublish(t *testing.T) {
	s, ctx := socialTestService(t)
	s.SetDelivery(s.content)
	ids := attachmentIDs(t, s, ctx, "Author", "Voter", "Reader")
	author, voter, reader := ids[0], ids[1], ids[2]
	deadline := time.Now().Add(time.Hour)
	publish := func(settings newPoll, key string) Post {
		t.Helper()
		p, err := s.CreatePost(ctx, author, NewPost{
			Audience: "public", Poll: &settings, requestKey: key, image: gifBytes(t),
		})
		if err != nil || p.Poll == nil || p.Attachment == nil || p.Attachment.Kind != "gif" {
			t.Fatalf("publish: %+v %v", p, err)
		}
		return p
	}
	read := func(id, viewer int64) *pollView {
		t.Helper()
		p, err := s.byID(ctx, id, viewer)
		if err != nil || p.Poll == nil {
			t.Fatalf("read poll: %+v %v", p, err)
		}
		return p.Poll
	}
	vote := func(who, post int64, version int, choices ...int16) error {
		return s.votePoll(ctx, who, post, pollVote{choices, &version})
	}
	requireCode := func(err error, code string) {
		t.Helper()
		var apiErr *httpapi.Error
		if !errors.As(err, &apiErr) || apiErr.Code != code {
			t.Fatalf("wanted %s, got %v", code, err)
		}
	}
	checkNames := func(viewer, post int64, want []int64) {
		t.Helper()
		names, err := s.pollVoters(ctx, viewer, post, 0, 1)
		got := make([]int64, 0, len(names))
		for _, name := range names {
			got = append(got, name.ID)
		}
		if err != nil || !slices.Equal(got, want) {
			t.Fatalf("voter list: %v, %v; want %v", got, err, want)
		}
	}
	settings := newPoll{Question: "Quel jour?", Options: []string{"Friday", "Monday", "Tuesday"},
		Multiple: true, VoterVisibility: "anonymous"}
	anonymous := publish(settings, "4b2b3b3d-d29e-46cb-bd7d-b9343a5330a9")
	replayed := publish(settings, "4b2b3b3d-d29e-46cb-bd7d-b9343a5330a9")
	if replayed.ID != anonymous.ID || replayed.Attachment.ID != anonymous.Attachment.ID {
		t.Fatal("retry duplicated post or media")
	}
	requireCode(vote(voter, anonymous.ID, 0, 1, 1), "invalid_poll_vote")
	requireCode(vote(voter, anonymous.ID, 0, 9), "invalid_poll_vote")
	if err := vote(voter, anonymous.ID, 0, 3, 1); err != nil {
		t.Fatal(err)
	}
	if err := vote(voter, anonymous.ID, 0, 1, 3); err != nil {
		t.Fatal(err)
	}
	requireCode(vote(voter, anonymous.ID, 1, 2), "poll_vote_locked")
	first := read(anonymous.ID, voter)
	if !slices.Equal(first.Counts, []int64{1, 0, 1}) || !slices.Equal(first.MyChoices, []int16{1, 3}) || first.Version != 1 || first.CanSeeVoters {
		t.Fatalf("unexpected anonymous counts: %+v", first)
	}
	if other := read(anonymous.ID, reader); other.Counts != nil || len(other.MyChoices) != 0 {
		t.Fatalf("results leaked before vote: %+v", other)
	}
	checkNames(author, anonymous.ID, nil)

	settings.ClosesAt, settings.VoterVisibility, settings.ResultsAfterClose = &deadline, "author", true
	named := publish(settings, "")
	if err := vote(voter, named.ID, 0, 1); err != nil {
		t.Fatal(err)
	}
	if read(named.ID, voter).Counts != nil || read(named.ID, author).Counts != nil {
		t.Fatal("results appeared before close")
	}
	results, err := s.pollResults(ctx, voter, []int64{named.ID, anonymous.ID})
	var batchPoll pollView
	if err != nil || len(results) != 2 || json.Unmarshal(results[itoa(named.ID)], &batchPoll) != nil ||
		batchPoll.Closed || batchPoll.Counts != nil || batchPoll.ServerTime.IsZero() {
		t.Fatalf("batch poll before close: %+v %v", batchPoll, err)
	}
	checkNames(author, named.ID, nil)
	var wg sync.WaitGroup
	outcomes := make(chan error, 2)
	for _, option := range []int16{2, 3} {
		wg.Add(1)
		go func() { defer wg.Done(); outcomes <- vote(voter, named.ID, 1, option) }()
	}
	wg.Wait()
	close(outcomes)
	success := 0
	for err := range outcomes {
		if err == nil {
			success++
		} else {
			requireCode(err, "poll_vote_changed")
		}
	}
	if success != 1 {
		t.Fatalf("wanted one winning update, got %d", success)
	}
	if err := vote(reader, named.ID, 0, 1); err != nil {
		t.Fatal(err)
	}
	var queued int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM notification_delivery WHERE kind=$1`, PollClosedNotice).Scan(&queued); err != nil || queued != 2 {
		t.Fatalf("expected one job per eligible ballot: %d %v", queued, err)
	}
	if _, err := s.pool.Exec(ctx, `UPDATE social_post_polls SET closes_at=clock_timestamp()-interval '1 second' WHERE post_id=$1`, named.ID); err != nil {
		t.Fatal(err)
	}
	if err := vote(reader, named.ID, 0, 1); err != nil {
		t.Fatal("replay at close:", err)
	}
	requireCode(vote(reader, named.ID, 1, 2), "poll_vote_locked")
	checkNames(author, named.ID, []int64{reader})
	checkNames(voter, named.ID, nil)
	if closed := read(named.ID, voter); !closed.Closed || len(closed.Counts) != 3 || closed.Counts[0] != 1 {
		t.Fatalf("closed poll: %+v", closed)
	}
	if ok, err := PollNoticeCurrent(ctx, s.pool, voter, named.ID); err != nil || !ok {
		t.Fatalf("closed notice access: %v %v", ok, err)
	}

	settings.VoterVisibility, settings.ResultsAfterClose = "readers", false
	publicNames := publish(settings, "")
	requireCode(vote(voter, publicNames.ID, 0, 2, 4), "invalid_poll_vote")
	if err := vote(voter, publicNames.ID, 0, 1); err != nil {
		t.Fatal(err)
	}
	checkNames(reader, publicNames.ID, nil)
	if err := vote(reader, publicNames.ID, 0, 1); err != nil {
		t.Fatal(err)
	}
	checkNames(reader, publicNames.ID, []int64{voter, reader})
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks (blocker_id,blocked_id) VALUES($1,$2)`, author, reader); err != nil {
		t.Fatal(err)
	}
	if results, err := s.pollResults(ctx, reader, []int64{publicNames.ID}); err != nil || len(results) != 0 {
		t.Fatalf("blocked poll batch: %+v %v", results, err)
	}
	if ok, err := PollNoticeCurrent(ctx, s.pool, reader, named.ID); err != nil || ok {
		t.Fatalf("blocked poll notice: %v %v", ok, err)
	}
	checkNames(reader, publicNames.ID, nil)
	requireHidden(t, vote(reader, publicNames.ID, 1, 2))
	if _, err := s.pool.Exec(ctx, `UPDATE social_posts SET hidden_at=now() WHERE id=$1`, publicNames.ID); err != nil {
		t.Fatal(err)
	}
	checkNames(voter, publicNames.ID, nil)
	requireHidden(t, vote(voter, publicNames.ID, 1, 2))
}

func TestPollChecksTimeAfterLock(t *testing.T) {
	s, ctx := socialTestService(t)
	ids := attachmentIDs(t, s, ctx, "Author", "Voter")
	deadline := time.Now().Add(time.Hour)
	p, err := s.CreatePost(ctx, ids[0], NewPost{Audience: "public", Poll: &newPoll{
		Question: "Question", Options: []string{"One", "Two"}, ClosesAt: &deadline,
	}})
	if err != nil {
		t.Fatal(err)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT post_id FROM social_post_polls WHERE post_id=$1 FOR UPDATE`, p.ID); err != nil {
		t.Fatal(err)
	}
	version := 0
	voted := make(chan error, 1)
	go func() { voted <- s.votePoll(ctx, ids[1], p.ID, pollVote{[]int16{1}, &version}) }()
	for until := time.Now().Add(5 * time.Second); ; {
		var waiting bool
		err := tx.QueryRow(ctx, `SELECT EXISTS (
		  SELECT 1 FROM pg_stat_activity activity WHERE wait_event_type='Lock' AND pg_backend_pid()=ANY(pg_blocking_pids(activity.pid))
		)`).Scan(&waiting)
		if err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		if time.Now().After(until) {
			t.Fatal("vote did not reach the poll lock")
		}
		if _, err := tx.Exec(ctx, `SELECT pg_stat_clear_snapshot()`); err != nil {
			t.Fatal(err)
		}
		time.Sleep(20 * time.Millisecond)
	}
	if _, err := tx.Exec(ctx, `UPDATE social_post_polls SET closes_at=clock_timestamp()-interval '1 second' WHERE post_id=$1`, p.ID); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	var apiErr *httpapi.Error
	if err := <-voted; !errors.As(err, &apiErr) || apiErr.Code != "poll_vote_locked" {
		t.Fatalf("expired first vote: %v", err)
	}
}
