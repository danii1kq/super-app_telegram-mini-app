// Package notify owns the notification outbox and the Telegram delivery worker.
package notify

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/apps/day"
	"github.com/danii1kq/srunal/internal/apps/pulse"
	"github.com/danii1kq/srunal/internal/apps/work"
	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/botnotice"
	"github.com/danii1kq/srunal/internal/core/social"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

// Sender is the Bot API surface the worker needs. A test double implements it.
type Sender interface {
	SendMessage(ctx context.Context, req telegram.SendMessageRequest) (int64, error)
}

// Worker drains notification_delivery rows and sends them through the Bot API.
type Worker struct {
	pool     *postgres.Pool
	bot      Sender
	delivery *secure.Cipher
	// identity opens the sealed Telegram id; in production it is a different
	// key from the delivery key.
	identity *secure.Cipher
	// batch bounds one tick so a backlog never holds the pool.
	batch int
	// now is injectable so tests can control retry timing.
	now        func() time.Time
	miniAppURL string
	retryUntil time.Time
}

func NewWorker(pool *postgres.Pool, bot Sender, delivery, identity *secure.Cipher, base ...string) *Worker {
	w := &Worker{pool: pool, bot: bot, delivery: delivery, identity: identity, batch: 20, now: time.Now}
	if len(base) > 0 {
		w.miniAppURL = base[0]
	}
	return w
}

// Run polls the outbox until ctx is cancelled.
func (w *Worker) Run(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	cleanup := time.NewTicker(time.Hour)
	defer cleanup.Stop()
	pollsBackfilled := false

	for {
		select {
		case <-ctx.Done():
			return
		case <-cleanup.C:
			if err := day.CleanExpiredForwards(ctx, w.pool); err != nil {
				slog.Error("clean calendar drafts", "err", err)
			}
		case <-ticker.C:
			if !pollsBackfilled {
				var err error
				pollsBackfilled, err = w.backfillPollNotices(ctx)
				if err != nil {
					slog.Error("poll notice backfill", "err", err)
				}
			}
			if err := w.queueAnnouncements(ctx); err != nil {
				slog.Error("queue announcements", "err", err)
			}
			if err := w.tick(ctx); err != nil {
				slog.Error("notify tick", "err", err)
			}
		}
	}
}

// payload is the sealed body a delivery carries.
type payload struct {
	OfferID     string   `json:"offer_id,omitempty"`
	TargetPrice *int64   `json:"target_price,omitempty"`
	Text        string   `json:"text"`
	ButtonURL   string   `json:"button_url"`
	ButtonText  string   `json:"button_text"`
	Categories  []string `json:"categories,omitempty"`
	ExpiresAt   string   `json:"expires_at,omitempty"`
}

// job is one claimed row.
type job struct {
	id              int64
	userID          int64
	kind            string
	sealed          []byte
	keyID           string
	dedupeKey       string
	subject         *string
	version         *int64
	attempts        int
	claimToken      string
	reminderVersion *int
}

// tick claims a batch and sends it.
//
// Claiming uses FOR UPDATE SKIP LOCKED so two workers never send the same row.
// A row is marked sent, skipped or failed; a temporary failure is retried with
// a delay Telegram asked for.
func (w *Worker) tick(ctx context.Context) error {
	if w.now().Before(w.retryUntil) {
		return nil
	}
	jobs, err := w.claim(ctx)
	if err != nil {
		return err
	}
	for _, item := range jobs {
		w.deliver(ctx, item)
		if w.now().Before(w.retryUntil) {
			_, err := w.pool.Exec(ctx, `UPDATE notification_delivery
			 SET next_attempt_at=greatest(next_attempt_at,$2),claim_token=NULL,lease_until=NULL
			 WHERE claim_token=$1 AND state='pending'`, item.claimToken, w.retryUntil)
			return err
		}
	}
	return nil
}

func (w *Worker) claim(ctx context.Context) ([]job, error) {
	token, err := secure.NewToken(24)
	if err != nil {
		return nil, err
	}
	rows, err := w.pool.Query(ctx, `WITH picked AS (
 SELECT id FROM notification_delivery WHERE state='pending' AND next_attempt_at<=now() AND (lease_until IS NULL OR lease_until<=now()) ORDER BY next_attempt_at,id LIMIT $1 FOR UPDATE SKIP LOCKED
 ) UPDATE notification_delivery n SET lease_until=now()+interval '10 minutes',claim_token=$2 FROM picked WHERE n.id=picked.id
 RETURNING n.id,n.user_id,n.kind,n.payload_sealed,n.payload_key_id,n.dedupe_key,n.subject,n.subject_version,n.attempts,n.claim_token,n.reminder_version`, w.batch, token)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []job{}
	for rows.Next() {
		var j job
		if err = rows.Scan(&j.id, &j.userID, &j.kind, &j.sealed, &j.keyID, &j.dedupeKey, &j.subject, &j.version, &j.attempts, &j.claimToken, &j.reminderVersion); err != nil {
			return nil, err
		}
		out = append(out, j)
	}
	return out, rows.Err()
}

// deliver sends one row and records the outcome.
func (w *Worker) deliver(ctx context.Context, item job) {
	var owned bool
	if err := w.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM notification_delivery WHERE id=$1 AND state='pending' AND claim_token=$2 AND lease_until>now())`, item.id, item.claimToken).Scan(&owned); err != nil || !owned {
		return
	}
	var allowed, enabled, showAmounts, chatAvailable bool
	var lang string
	if err := w.pool.QueryRow(ctx, `SELECT bot_notifications_opt_in,split_debt_notifications,split_debt_show_amounts,lang,bot_chat_available FROM user_settings WHERE user_id=$1`, item.userID).Scan(&allowed, &enabled, &showAmounts, &lang, &chatAvailable); err != nil {
		w.fail(ctx, item, "settings lookup failed", time.Minute)
		return
	}
	isActivity := item.kind == activity.DeliveryKind
	isReplyDigest := item.kind == activity.DigestKind
	isDay := item.kind == day.ReminderKind
	isPostReminder := item.kind == postReminderKind
	isMeeting := item.kind == pulse.MeetingInvited || item.kind == pulse.MeetingMoved || item.kind == pulse.MeetingCancelled
	isPoll := item.kind == social.PollClosedNotice
	isWork := strings.HasPrefix(item.kind, "work.")
	isAnnouncement := item.kind == announcementKind
	isSplit := strings.HasPrefix(item.kind, "split.")
	if !allowed || !chatAvailable || (!enabled && isSplit) {
		w.mark(ctx, item, "skipped", "notifications disabled")
		return
	}
	// Friend events have no per-event switch: the general opt-in above is the
	// whole decision, and the SruSplit debt switch must not silence them.
	if strings.HasPrefix(item.kind, "friend.") {
		// A request that was answered or cancelled while the message waited must
		// not arrive afterwards.
		if item.subject != nil && strings.HasPrefix(*item.subject, "friend:") {
			parts := strings.Split(strings.TrimPrefix(*item.subject, "friend:"), ":")
			if len(parts) == 2 {
				low, errLow := strconv.ParseInt(parts[0], 10, 64)
				high, errHigh := strconv.ParseInt(parts[1], 10, 64)
				if errLow != nil || errHigh != nil {
					w.mark(ctx, item, "failed", "invalid friend subject")
					return
				}
				var state string
				var current int
				if err := w.pool.QueryRow(ctx,
					`SELECT state, version FROM social_friend_requests WHERE user_low=$1 AND user_high=$2`,
					low, high,
				).Scan(&state, &current); err != nil {
					w.mark(ctx, item, "skipped", "request unavailable")
					return
				}
				if state != "pending" || (item.version != nil && int64(current) != *item.version) {
					w.mark(ctx, item, "skipped", "request changed")
					return
				}
			}
		}
	}
	if strings.HasPrefix(item.kind, "tinder.") {
		if !allowed {
			w.mark(ctx, item, "skipped", "notifications disabled")
			return
		}
		column := "tinder_like_notifications"
		if item.kind == "tinder.matched" {
			column = "tinder_match_notifications"
		} else if item.kind != "tinder.liked" {
			w.mark(ctx, item, "failed", "unknown tinder event")
			return
		}
		if err := w.pool.QueryRow(ctx, `SELECT `+column+` FROM user_settings WHERE user_id=$1`, item.userID).Scan(&enabled); err != nil {
			w.fail(ctx, item, "settings lookup failed", time.Minute)
			return
		}
		if !enabled {
			w.mark(ctx, item, "skipped", "notifications disabled")
			return
		}
	}
	if item.subject != nil && strings.HasPrefix(*item.subject, "debt:") {
		debtID, err := strconv.ParseInt(strings.TrimPrefix(*item.subject, "debt:"), 10, 64)
		if err != nil {
			w.mark(ctx, item, "failed", "invalid debt subject")
			return
		}
		var current int64
		if err = w.pool.QueryRow(ctx, `SELECT d.version FROM split_debts d
		 JOIN split_members m ON m.group_id=d.group_id AND m.user_id=$2 AND m.state='active'
		 WHERE d.id=$1 AND $2 IN (d.debtor_id,d.creditor_id)`, debtID, item.userID).Scan(&current); err != nil {
			w.mark(ctx, item, "skipped", "debt unavailable")
			return
		}
		if item.version == nil || current != *item.version {
			w.mark(ctx, item, "skipped", "debt changed")
			return
		}
		if item.kind == "split.debt_reminder" {
			var active bool
			if item.reminderVersion == nil {
				w.mark(ctx, item, "skipped", "missing agreement")
				return
			}
			if err = w.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM split_reminder_agreements a WHERE a.debt_id=$1 AND a.status='active' AND a.version=$2 AND NOT EXISTS(SELECT 1 FROM split_debt_payments p WHERE p.debt_id=$1 AND p.status='pending'))`, debtID, *item.reminderVersion).Scan(&active); err != nil {
				w.fail(ctx, item, "agreement lookup failed", time.Minute)
				return
			}
			if !active {
				w.mark(ctx, item, "skipped", "agreement inactive or payment pending")
				return
			}
		}
	}

	// A newer change to the same subject makes an older unsent message stale:
	// sending "you owe 4000" after the debt was settled would be wrong.
	if item.subject != nil {
		var newer bool
		if err := w.pool.QueryRow(ctx,
			`SELECT EXISTS (
			   SELECT 1 FROM notification_delivery
			    WHERE subject = $1 AND user_id = $2 AND state = 'pending'
			      AND coalesce(subject_version, 0) > coalesce($3, 0))`,
			*item.subject, item.userID, item.version,
		).Scan(&newer); err != nil {
			w.fail(ctx, item, "lookup: "+err.Error(), time.Minute)
			return
		}
		if newer {
			w.mark(ctx, item, "skipped", "superseded by a newer change")
			return
		}
	}

	// The chat id is the Telegram id of the person, sealed in the identity table.
	chatID, err := w.chatID(ctx, item.userID)
	if err != nil {
		// No linked Telegram chat: nothing to send to, and retrying will not help.
		w.mark(ctx, item, "skipped", "no telegram chat")
		return
	}

	aad := noticeAAD(item.userID, item.dedupeKey)
	if isMeeting || isPoll || isAnnouncement {
		aad = botnotice.AAD(item.userID, item.dedupeKey)
	} else if isActivity || isReplyDigest {
		aad = activity.DeliveryAAD(item.userID, item.dedupeKey)
	} else if isDay {
		aad = day.ReminderAAD(item.userID, item.dedupeKey)
	} else if isPostReminder {
		aad = postReminderAAD(item.userID, item.dedupeKey)
	} else if isWork {
		aad = work.NoticeAAD(item.userID, item.dedupeKey)
	} else if strings.HasPrefix(item.kind, "tinder.") {
		aad = "tinder_notice:" + strconv.FormatInt(item.userID, 10) + ":" + item.dedupeKey
	} else if strings.HasPrefix(item.kind, "friend.") {
		aad = "friend_notice:" + strconv.FormatInt(item.userID, 10) + ":" + item.dedupeKey
	} else if strings.HasPrefix(item.kind, "skid.") {
		aad = "skid_notice:" + strconv.FormatInt(item.userID, 10) + ":" + item.dedupeKey
	}
	raw, err := w.delivery.Open(secure.Sealed{KeyID: item.keyID, Ciphertext: item.sealed}, aad)
	if err != nil {
		w.mark(ctx, item, "failed", "payload cannot be opened")
		return
	}
	var body payload
	var silent bool
	if isMeeting || isPoll || isWork || isAnnouncement {
		if isMeeting {
			body, err = w.meetingNotice(ctx, item, string(raw), lang)
		} else if isPoll {
			body, err = w.pollNotice(ctx, item, string(raw), lang)
		} else if isAnnouncement {
			body, err = w.announcementNotice(ctx, item, string(raw), lang)
		} else {
			body, err = w.workNotice(ctx, item, lang)
		}
		if err != nil {
			w.fail(ctx, item, "event lookup failed", time.Minute)
			return
		}
		if body.Text == "" {
			w.mark(ctx, item, "skipped", "event unavailable")
			return
		}
		var zone string
		var start, end *int16
		err = w.pool.QueryRow(ctx, `SELECT timezone,activity_quiet_start,activity_quiet_end FROM user_settings WHERE user_id=$1`, item.userID).Scan(&zone, &start, &end)
		if err != nil {
			w.fail(ctx, item, "quiet hours lookup failed", time.Minute)
			return
		}
		if until := activity.QuietEnd(w.now(), zone, start, end); !until.IsZero() {
			silent = item.kind == pulse.MeetingMoved || item.kind == pulse.MeetingCancelled
			if !silent {
				if err := w.deferUntil(ctx, item, until); err != nil {
					w.fail(ctx, item, "quiet hours deferral failed", time.Minute)
				}
				return
			}
		}
	} else if isActivity || isReplyDigest {
		if isReplyDigest {
			body, err = w.activityDigest(ctx, item, lang)
		} else {
			body, err = w.activityNotice(ctx, item, string(raw), lang)
		}
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && body.Text == "") {
			w.mark(ctx, item, "skipped", "activity unavailable")
			return
		}
		if err != nil {
			w.fail(ctx, item, "activity lookup failed", time.Minute)
			return
		}
	} else if isDay {
		body, err = w.dayReminder(ctx, item, string(raw), lang)
		if err != nil {
			w.fail(ctx, item, "day reminder lookup failed", time.Minute)
			return
		}
		if body.Text == "" {
			w.mark(ctx, item, "skipped", "day event changed or expired")
			return
		}
	} else if isPostReminder {
		body, err = w.postReminder(ctx, item, string(raw), lang)
		if err != nil {
			w.fail(ctx, item, "post reminder lookup failed", time.Minute)
			return
		}
		if body.Text == "" {
			w.mark(ctx, item, "skipped", "post reminder unavailable")
			return
		}
	} else if err := json.Unmarshal(raw, &body); err != nil {
		w.mark(ctx, item, "failed", "payload is malformed")
		return
	}

	if strings.HasPrefix(item.kind, "skid.") {
		expiry, err := time.Parse(time.RFC3339, body.ExpiresAt)
		if (item.kind != "skid.digest" && item.kind != "skid.price") || err != nil {
			w.mark(ctx, item, "failed", "invalid skid digest")
			return
		}
		if !w.now().Before(expiry) {
			w.mark(ctx, item, "skipped", "offers expired")
			return
		}
		var subscribed bool
		var lookupErr error
		if item.kind == "skid.price" {
			if body.OfferID == "" || body.TargetPrice == nil || *body.TargetPrice <= 0 {
				w.mark(ctx, item, "failed", "invalid price watch")
				return
			}
			lookupErr = w.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM skid_price_watches w JOIN skid_current_prices p ON p.offer_id=w.offer_id WHERE w.user_id=$1 AND w.offer_id=$2 AND w.target_price=$3 AND p.available AND p.expires_at>$4 AND p.price<=w.target_price)`, item.userID, body.OfferID, *body.TargetPrice, w.now()).Scan(&subscribed)
		} else {
			if len(body.Categories) == 0 {
				w.mark(ctx, item, "failed", "empty digest")
				return
			}
			lookupErr = w.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM skid_subscriptions WHERE user_id=$1 AND section=ANY($2::text[]))`, item.userID, body.Categories).Scan(&subscribed)
		}
		if lookupErr != nil {
			w.fail(ctx, item, "subscriptions lookup failed", time.Minute)
			return
		}
		if !subscribed {
			w.mark(ctx, item, "skipped", "unsubscribed")
			return
		}
	}

	if !showAmounts && isSplit {
		body.Text = "SruSplit: есть обновление. Откройте приложение для подробностей."
		if lang == "kk" {
			body.Text = "SruSplit: жаңарту бар. Мәліметтерді қолданбадан қараңыз."
		} else if lang == "en" {
			body.Text = "SruSplit: an update is available. Open the app for details."
		}
	}
	if !isActivity && !isReplyDigest && !isDay && !isPostReminder && !isMeeting && !isPoll && !isWork && !isAnnouncement {
		body.ButtonURL = telegram.NotificationLink(w.miniAppURL, body.ButtonURL)
	}
	request := telegram.SendMessageRequest{
		ChatID:              chatID,
		Text:                body.Text,
		DisableNotification: silent,
	}
	if body.ButtonURL != "" {
		request.ReplyMarkup = &telegram.InlineMarkup{
			InlineKeyboard: [][]telegram.InlineButton{{
				{Text: body.ButtonText, URL: body.ButtonURL},
			}},
		}
	}

	sendCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	started := w.now()
	_, err = w.bot.SendMessage(sendCtx, request)
	if err == nil {
		w.mark(ctx, item, "sent", "")
		return
	}

	var apiErr *telegram.APIError
	if errors.As(err, &apiErr) {
		if apiErr.RetryAfter > 0 {
			// Telegram asked to slow down: honour it instead of hammering.
			delay := time.Duration(apiErr.RetryAfter) * time.Second
			w.retryUntil = w.now().Add(delay)
			w.fail(ctx, item, "rate limited", delay)
			return
		}
		if isPermanent(apiErr.Description) {
			// The bot is blocked or the chat does not exist: retrying is pointless.
			if _, err := w.pool.Exec(ctx, `UPDATE user_settings SET bot_chat_available=false WHERE user_id=$1 AND updated_at<=$2`, item.userID, started); err != nil {
				w.fail(ctx, item, "chat settings update failed", time.Minute)
				return
			}
			w.mark(ctx, item, "skipped", "telegram refused")
			return
		}
	}

	// A network error or a 5xx: retry with backoff. Exactly-once is not promised
	// when the answer is lost, so a duplicate is possible and acceptable.
	backoff := time.Minute << min(item.attempts, 6)
	w.fail(ctx, item, "send failed", backoff)
}

// isPermanent reports whether retrying cannot help.
func isPermanent(description string) bool {
	switch description {
	case "Forbidden: bot was blocked by the user",
		"Forbidden: user is deactivated",
		"Bad Request: chat not found",
		"Forbidden: bot can't initiate conversation with a user":
		return true
	}
	return false
}

func (w *Worker) mark(ctx context.Context, item job, state, reason string) {
	_, err := w.pool.Exec(ctx,
		`UPDATE notification_delivery
		    SET state = $2, last_error = nullif($3, ''), sent_at = case when $2 = 'sent' then now() else sent_at end
		  WHERE id = $1 AND claim_token=$4`, item.id, state, reason, item.claimToken)
	if err != nil {
		slog.Error("notify: mark", "err", err)
	}
}

func (w *Worker) fail(ctx context.Context, item job, reason string, delay time.Duration) {
	_, err := w.pool.Exec(ctx,
		`UPDATE notification_delivery
		    SET attempts = attempts + 1,
		        last_error = $2,
		        next_attempt_at = $3,
		        state = case when attempts + 1 >= 8 then 'failed' else 'pending' end,
		  lease_until=NULL,claim_token=NULL
 WHERE id = $1 AND claim_token=$4`, item.id, reason, w.now().Add(delay), item.claimToken)
	if err != nil {
		slog.Error("notify: fail", "err", err)
	}
}

// chatID returns the Telegram id of a person, or an error when there is none.
//
// The id is sealed in the identity table; the worker opens it with the identity
// key it is given, not with the content key.
func (w *Worker) chatID(ctx context.Context, userID int64) (int64, error) {
	var sealed []byte
	var keyID string
	err := w.pool.QueryRow(ctx,
		`SELECT telegram_id_sealed, key_id FROM users WHERE id = $1 AND status = 'active'`, userID,
	).Scan(&sealed, &keyID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, errors.New("notify: no such user")
		}
		return 0, err
	}
	raw, err := w.identity.Open(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, "user:telegram_id")
	if err != nil {
		return 0, err
	}
	return strconv.ParseInt(string(raw), 10, 64)
}

func noticeAAD(userID int64, dedupeKey string) string {
	return "split_notice:" + strconv.FormatInt(userID, 10) + ":" + dedupeKey
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
