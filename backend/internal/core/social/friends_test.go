package social

import (
	"bytes"
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TestFriendRequestLifecycle walks the whole path: ask, see it from both sides,
// accept, and confirm the pair exists once.
func TestFriendRequestLifecycle(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	relation, err := s.RequestFriend(ctx, alice, bob)
	if err != nil || relation.State != RelationOutgoing {
		t.Fatalf("request: %#v %v", relation, err)
	}

	fromAlice, err := s.Relation(ctx, alice, bob)
	if err != nil || fromAlice.State != RelationOutgoing {
		t.Fatalf("sender sees outgoing: %#v %v", fromAlice, err)
	}
	fromBob, err := s.Relation(ctx, bob, alice)
	if err != nil || fromBob.State != RelationIncoming {
		t.Fatalf("recipient sees incoming: %#v %v", fromBob, err)
	}

	incoming, err := s.FriendRequests(ctx, bob, false, 10)
	if err != nil || len(incoming) != 1 || incoming[0].Person.ID != alice {
		t.Fatalf("incoming list: %#v %v", incoming, err)
	}
	outgoing, err := s.FriendRequests(ctx, alice, true, 10)
	if err != nil || len(outgoing) != 1 || outgoing[0].Person.ID != bob {
		t.Fatalf("outgoing list: %#v %v", outgoing, err)
	}

	accepted, err := s.RespondFriendRequest(ctx, bob, alice, true, fromBob.Version)
	if err != nil || accepted.State != RelationFriends {
		t.Fatalf("accept: %#v %v", accepted, err)
	}
	if friends, err := s.AreFriends(ctx, alice, bob); err != nil || !friends {
		t.Fatalf("friendship missing: %v %v", friends, err)
	}
	// Accepting twice must be safe, not a second row.
	if again, err := s.RespondFriendRequest(ctx, bob, alice, true, 0); err != nil || again.State != RelationFriends {
		t.Fatalf("idempotent accept: %#v %v", again, err)
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM social_friends`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("expected one friendship row, got %d (%v)", count, err)
	}
}

// TestFriendCounterRequestIsNotConsent covers the case the plan calls out: two
// people asking at the same time must not become friends without an answer.
func TestFriendCounterRequestIsNotConsent(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	if _, err := s.RequestFriend(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	relation, err := s.RequestFriend(ctx, bob, alice)
	if err != nil {
		t.Fatal(err)
	}
	if relation.State != RelationIncoming {
		t.Fatalf("counter request must stay incoming, got %q", relation.State)
	}
	if friends, err := s.AreFriends(ctx, alice, bob); err != nil || friends {
		t.Fatalf("counter request created a friendship: %v %v", friends, err)
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM social_friend_requests`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("expected one request row, got %d (%v)", count, err)
	}
}

// TestFriendConcurrentRequestsCreateOneRow runs both requests at once: the
// unique unordered pair must hold under a race.
func TestFriendConcurrentRequestsCreateOneRow(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	var wg sync.WaitGroup
	for _, pair := range [][2]int64{{alice, bob}, {bob, alice}} {
		wg.Add(1)
		go func(from, to int64) {
			defer wg.Done()
			_, _ = s.RequestFriend(ctx, from, to)
		}(pair[0], pair[1])
	}
	wg.Wait()

	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM social_friend_requests`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("concurrent requests made %d rows (%v)", count, err)
	}
	if friends, err := s.AreFriends(ctx, alice, bob); err != nil || friends {
		t.Fatalf("concurrent requests became a friendship: %v %v", friends, err)
	}
}

// TestFriendStaleButtonCannotAcceptNewerRequest is the button-from-an-old-message
// case: cancel, ask again, then press the old button.
func TestFriendStaleButtonCannotAcceptNewerRequest(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	first, err := s.RequestFriend(ctx, alice, bob)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.CancelFriendRequest(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	second, err := s.RequestFriend(ctx, alice, bob)
	if err != nil {
		t.Fatal(err)
	}
	if second.Version <= first.Version {
		t.Fatalf("version did not move: %d then %d", first.Version, second.Version)
	}
	if _, err := s.RespondFriendRequest(ctx, bob, alice, true, first.Version); err == nil {
		t.Fatal("stale version accepted the new request")
	}
	if friends, err := s.AreFriends(ctx, alice, bob); err != nil || friends {
		t.Fatalf("stale accept created a friendship: %v %v", friends, err)
	}
	if _, err := s.RespondFriendRequest(ctx, bob, alice, true, second.Version); err != nil {
		t.Fatalf("current version rejected: %v", err)
	}
}

// TestFriendRequestCannotAnswerItself checks that the sender cannot accept.
func TestFriendRequestCannotAnswerItself(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	if _, err := s.RequestFriend(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	if _, err := s.RespondFriendRequest(ctx, alice, bob, true, 0); err == nil {
		t.Fatal("sender accepted their own request")
	}
}

// TestFriendBlockedPairIsClosed covers a block in either direction.
func TestFriendBlockedPairIsClosed(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, bob, alice); err != nil {
		t.Fatal(err)
	}
	if _, err := s.RequestFriend(ctx, alice, bob); err == nil {
		t.Fatal("request to a blocking user was accepted")
	}
	relation, err := s.Relation(ctx, alice, bob)
	if err != nil || relation.State != RelationBlocked {
		t.Fatalf("relation with a block: %#v %v", relation, err)
	}
}

// TestFriendRemoveAndRepeat covers unfriending and becoming friends again.
func TestFriendRemoveAndRepeat(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	if _, err := s.RequestFriend(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	if _, err := s.RespondFriendRequest(ctx, bob, alice, true, 0); err != nil {
		t.Fatal(err)
	}
	if err := s.RemoveFriend(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	if friends, err := s.AreFriends(ctx, alice, bob); err != nil || friends {
		t.Fatalf("friendship survived removal: %v %v", friends, err)
	}
	if _, err := s.RequestFriend(ctx, bob, alice); err != nil {
		t.Fatalf("re-request after removal: %v", err)
	}
	if _, err := s.RespondFriendRequest(ctx, alice, bob, true, 0); err != nil {
		t.Fatalf("re-accept: %v", err)
	}
	if friends, err := s.AreFriends(ctx, alice, bob); err != nil || !friends {
		t.Fatalf("second friendship missing: %v %v", friends, err)
	}
}

// TestFriendListSearchAndPaging checks the list the SruSplit picker uses.
func TestFriendListSearchAndPaging(t *testing.T) {
	s, ctx := friendTestService(t)
	owner := friendUser(t, s, ctx, "owner")

	names := []string{"Айдар", "Мадина", "Ерасыл", "Алия"}
	for _, name := range names {
		other := friendUser(t, s, ctx, name)
		if _, err := s.RequestFriend(ctx, owner, other); err != nil {
			t.Fatal(err)
		}
		if _, err := s.RespondFriendRequest(ctx, other, owner, true, 0); err != nil {
			t.Fatal(err)
		}
	}

	all, err := s.Friends(ctx, owner, "", 0, 10)
	if err != nil || len(all) != 4 {
		t.Fatalf("friends: %d %v", len(all), err)
	}
	found, err := s.Friends(ctx, owner, "Али", 0, 10)
	if err != nil || len(found) != 1 || found[0].PublicName != "Алия" {
		t.Fatalf("search: %#v %v", found, err)
	}
	first, err := s.Friends(ctx, owner, "", 0, 2)
	if err != nil || len(first) != 2 {
		t.Fatalf("first page: %d %v", len(first), err)
	}
	second, err := s.Friends(ctx, owner, "", first[1].ID, 2)
	if err != nil || len(second) != 2 {
		t.Fatalf("second page: %d %v", len(second), err)
	}
	if first[1].ID <= second[0].ID {
		t.Fatal("friend pages overlap")
	}
}

// TestFriendNoticeQueuedForRecipient proves the outbox row is written in the
// same transaction as the request, and that the split switch does not silence
// it. No real message is sent: only the row is checked.
func TestFriendNoticeQueuedForRecipient(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	// The recipient turned off SruSplit debt messages; friend events must ignore
	// that switch.
	if _, err := s.pool.Exec(ctx,
		`INSERT INTO user_settings (user_id, split_debt_notifications) VALUES ($1, false)`, bob,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := s.RequestFriend(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	var kind, subject string
	var version int64
	if err := s.pool.QueryRow(ctx,
		`SELECT kind, coalesce(subject,''), coalesce(subject_version,0) FROM notification_delivery WHERE user_id = $1`, bob,
	).Scan(&kind, &subject, &version); err != nil {
		t.Fatalf("no notice queued: %v", err)
	}
	if kind != "friend.request" {
		t.Fatalf("unexpected kind %q", kind)
	}
	if subject == "" || version == 0 {
		t.Fatalf("notice has no subject/version: %q %d", subject, version)
	}
}

// TestFriendNoticeSkippedWhenOptedOut checks the general switch still wins.
func TestFriendNoticeSkippedWhenOptedOut(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob")
	alice, bob := ids[0], ids[1]

	if _, err := s.pool.Exec(ctx,
		`INSERT INTO user_settings (user_id, bot_notifications_opt_in) VALUES ($1, false)`, bob,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := s.RequestFriend(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := s.pool.QueryRow(ctx,
		`SELECT count(*) FROM notification_delivery WHERE user_id = $1`, bob,
	).Scan(&count); err != nil || count != 0 {
		t.Fatalf("opted-out user got %d notices (%v)", count, err)
	}
	if err := s.pool.QueryRow(ctx,
		`SELECT count(*) FROM user_activity WHERE user_id = $1 AND kind = 'friend_request' AND target_id = $2`, bob, alice,
	).Scan(&count); err != nil || count != 1 {
		t.Fatalf("recipient activity missing: %d (%v)", count, err)
	}
}

// TestMutualFollowsBecameFriends checks the migration rule: mutual follows turn
// into friendships, one-way follows do not.
func TestMutualFollowsBecameFriends(t *testing.T) {
	s, ctx := friendTestService(t)
	ids := friendUsers(t, s, ctx, "alice", "bob", "carol")
	alice, bob, carol := ids[0], ids[1], ids[2]

	if err := s.Follow(ctx, alice, bob); err != nil {
		t.Fatal(err)
	}
	if err := s.Follow(ctx, bob, alice); err != nil {
		t.Fatal(err)
	}
	if err := s.Follow(ctx, carol, alice); err != nil {
		t.Fatal(err)
	}
	migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", "000034_friends.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	// Re-running the backfill is the same statement the migration ran, without
	// the CREATE TABLE part that already happened.
	backfill := migration
	if index := bytes.Index(migration, []byte("INSERT INTO social_friends")); index >= 0 {
		backfill = migration[index:]
	}
	if _, err := s.pool.Exec(ctx, string(backfill)); err != nil {
		t.Fatalf("backfill: %v", err)
	}
	if friends, err := s.AreFriends(ctx, alice, bob); err != nil || !friends {
		t.Fatalf("mutual follows not migrated: %v %v", friends, err)
	}
	if friends, err := s.AreFriends(ctx, alice, carol); err != nil || friends {
		t.Fatalf("one-way follow became a friendship: %v %v", friends, err)
	}
}

func friendUser(t *testing.T, s *Service, ctx context.Context, name string) int64 {
	t.Helper()
	var id int64
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO users (telegram_id_lookup, telegram_id_sealed, key_id, public_name)
		 VALUES ($1, ''::bytea, 'test', $2) RETURNING id`, name, name,
	).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func friendUsers(t *testing.T, s *Service, ctx context.Context, names ...string) []int64 {
	t.Helper()
	out := make([]int64, 0, len(names))
	for _, name := range names {
		out = append(out, friendUser(t, s, ctx, name))
	}
	return out
}

// friendTestService builds an isolated schema with the tables friendship needs.
func friendTestService(t *testing.T) (*Service, context.Context) {
	t.Helper()
	dsn := os.Getenv("SRUNAL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SRUNAL_TEST_DATABASE_URL for isolated PostgreSQL integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := "friend_test_" + strconv.FormatInt(time.Now().UnixNano(), 36)
	name := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.Exec(ctx, `CREATE SCHEMA `+name); err != nil {
		admin.Close(ctx)
		t.Fatal(err)
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		_, _ = admin.Exec(context.Background(), `DROP SCHEMA `+name+` CASCADE`)
		_ = admin.Close(context.Background())
	})
	for _, file := range []string{
		"000001_core_identity.up.sql",
		"000002_social_chat.up.sql",
		"000012_social_views.up.sql",
		"000034_friends.up.sql",
		"000042_roles_and_moderation.up.sql",
		"000060_user_activity.up.sql",
		"000084_discussion_watches.up.sql",
		"000085_feed_polls.up.sql",
	} {
		migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", file))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(migration)); err != nil {
			t.Fatalf("%s: %v", file, err)
		}
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	// The two switches and the outbox are all friendship needs from the split
	// migrations; adding them here keeps the fixture small and independent.
	for _, statement := range []string{
		`ALTER TABLE user_settings ADD COLUMN bot_notifications_opt_in boolean NOT NULL DEFAULT true`,
		`ALTER TABLE user_settings ADD COLUMN split_debt_notifications boolean NOT NULL DEFAULT true`,
		`ALTER TABLE user_settings ADD COLUMN split_debt_show_amounts boolean NOT NULL DEFAULT true`,
		`CREATE TABLE notification_delivery (
			id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
			user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			kind text NOT NULL,
			payload_sealed bytea NOT NULL,
			payload_key_id text NOT NULL,
			dedupe_key text NOT NULL,
			subject text,
			subject_version bigint,
			reminder_version integer,
			state text NOT NULL DEFAULT 'pending',
			attempts integer NOT NULL DEFAULT 0,
			next_attempt_at timestamptz NOT NULL DEFAULT now(),
			lease_until timestamptz,
			claim_token text,
			last_error text,
			sent_at timestamptz,
			created_at timestamptz NOT NULL DEFAULT now(),
			UNIQUE (user_id, dedupe_key)
		)`,
	} {
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatalf("fixture: %v", err)
		}
	}
	service := NewService(&postgres.Pool{Pool: pool}, cipher)
	service.SetDelivery(cipher)
	return service, ctx
}
