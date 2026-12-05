package notify

import (
	"context"
	"os"
	"strings"
	"testing"
)

func TestPollBackfillDeliversOnlyVisibleResults(t *testing.T) {
	w, bot, _ := leaseFixture(t)
	ctx := context.Background()
	exec := func(sql string) {
		t.Helper()
		if _, err := w.pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"000085_feed_polls.up.sql", "000088_poll_notice_backfill.up.sql"} {
		raw, err := os.ReadFile("../../../../db/migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		exec(string(raw))
	}
	exec(`UPDATE poll_notice_backfill SET cutover=now()-interval '1 hour';
	 INSERT INTO social_posts(author_id,body_public) VALUES (1,'public post'),(1,'moderated post');
	 UPDATE social_posts SET hidden_at=now() WHERE id=2;
	 INSERT INTO social_post_polls(post_id,question,options,multiple,voter_visibility,results_after_close,closes_at)
	 VALUES (1,'question',ARRAY['one','two'],false,'anonymous',true,now()-interval '1 minute'),
	        (2,'question',ARRAY['one','two'],false,'anonymous',true,now()-interval '1 minute');
	 INSERT INTO social_poll_ballots(post_id,user_id,choices,version) VALUES(1,1,ARRAY[1],1),(2,1,ARRAY[2],1);
	 UPDATE user_settings SET split_debt_notifications=false WHERE user_id=1;`)
	for range 2 {
		if done, err := w.backfillPollNotices(ctx); err != nil || !done {
			t.Fatalf("backfill: %v %v", done, err)
		}
		if err := w.tick(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if len(bot.messages) != 1 || bot.messages[0].ReplyMarkup == nil ||
		!strings.HasSuffix(bot.messages[0].ReplyMarkup.InlineKeyboard[0][0].URL, "start=feed_post_1") {
		t.Fatalf("expected a single link to the visible poll: %+v", bot.messages)
	}
}
