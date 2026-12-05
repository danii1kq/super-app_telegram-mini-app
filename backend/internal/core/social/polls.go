package social

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/botnotice"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

type newPoll struct {
	Question          string     `json:"question"`
	Options           []string   `json:"options"`
	Multiple          bool       `json:"multiple"`
	VoterVisibility   string     `json:"voter_visibility"`
	ResultsAfterClose bool       `json:"results_after_close"`
	ClosesAt          *time.Time `json:"closes_at"`
}

type pollView struct {
	newPoll
	Closed       bool      `json:"closed"`
	MyChoices    []int16   `json:"my_choices"`
	Version      int       `json:"version"`
	Counts       []int64   `json:"counts,omitempty"`
	CanSeeVoters bool      `json:"can_see_voters"`
	ServerTime   time.Time `json:"server_time"`
}

func validatePoll(poll *newPoll, audience string) error {
	invalid := httpapi.BadRequest("invalid_poll", "Проверьте вопрос, варианты и настройки опроса")
	valid := func(value string, maxLength int) bool {
		return value != "" && utf8.RuneCountInString(value) <= maxLength && !strings.ContainsFunc(value, unicode.IsControl)
	}
	poll.Question = strings.TrimSpace(poll.Question)
	if audience != "public" || !valid(poll.Question, 300) || len(poll.Options) < 2 || len(poll.Options) > 5 ||
		poll.ResultsAfterClose && poll.ClosesAt == nil {
		return invalid
	}
	if poll.VoterVisibility == "" {
		poll.VoterVisibility = "anonymous"
	}
	if !slices.Contains([]string{"anonymous", "author", "readers"}, poll.VoterVisibility) {
		return invalid
	}
	for i, option := range poll.Options {
		option = strings.TrimSpace(option)
		if !valid(option, 100) || slices.ContainsFunc(poll.Options[:i], func(other string) bool { return strings.EqualFold(other, option) }) {
			return invalid
		}
		poll.Options[i] = option
	}
	return nil
}

func insertPoll(ctx context.Context, tx pgx.Tx, id int64, poll *newPoll) error {
	tag, err := tx.Exec(ctx, `INSERT INTO social_post_polls
	  (post_id,question,options,multiple,voter_visibility,results_after_close,closes_at)
	  SELECT $1,$2,$3,$4,$5,$6,$7 WHERE $7::timestamptz IS NULL OR $7 > clock_timestamp()`,
		id, poll.Question, poll.Options, poll.Multiple, poll.VoterVisibility, poll.ResultsAfterClose, poll.ClosesAt)
	if err == nil && tag.RowsAffected() == 0 {
		return httpapi.BadRequest("invalid_poll_deadline", "Выберите дату закрытия в будущем")
	}
	return err
}

// These expressions run in the existing post query, with one indexed ballot lookup per poll.
const pollResultsSQL = `(poll.closes_at<=statement_timestamp() OR (NOT poll.results_after_close AND ballot.user_id IS NOT NULL))`
const pollVotersSQL = `(` + pollResultsSQL + ` AND (poll.voter_visibility='readers' OR (poll.voter_visibility='author' AND p.author_id=$1)))`
const pollJoin = `
 LEFT JOIN social_post_polls poll ON poll.post_id=p.id
 LEFT JOIN social_poll_ballots ballot ON ballot.post_id=poll.post_id AND ballot.user_id=$1`
const pollProjection = `CASE WHEN poll.post_id IS NOT NULL THEN jsonb_build_object(
  'question',poll.question,'options',poll.options,'multiple',poll.multiple,'voter_visibility',poll.voter_visibility,
  'results_after_close',poll.results_after_close,'closes_at',poll.closes_at,
  'closed',coalesce(poll.closes_at<=statement_timestamp(),false),
  'server_time',statement_timestamp(),
  'my_choices',coalesce(ballot.choices,'{}'::smallint[]),'version',coalesce(ballot.version,0),
  'can_see_voters',coalesce(` + pollVotersSQL + `,false),
  'counts', CASE WHEN ` + pollResultsSQL + ` THEN (
    SELECT array_agg(coalesce(tally.total,0) ORDER BY opt.idx)
    FROM generate_subscripts(poll.options,1) opt(idx)
    LEFT JOIN (
      SELECT choice.idx,count(*) AS total FROM social_poll_ballots v
      CROSS JOIN LATERAL unnest(v.choices) choice(idx) WHERE v.post_id=poll.post_id GROUP BY choice.idx
    ) tally ON tally.idx=opt.idx
  ) END) END`

type pollVote struct {
	Choices []int16 `json:"choices"`
	Version *int    `json:"version"`
}

const PollClosedNotice = "feed.poll_closed"

func QueuePollClosed(ctx context.Context, tx pgx.Tx, delivery *secure.Cipher, viewer, post int64, closesAt time.Time) error {
	return botnotice.Enqueue(ctx, tx, delivery, viewer, PollClosedNotice, "post_poll:"+itoa(post), post, 1, closesAt)
}

func PollNoticeCurrent(ctx context.Context, pool *postgres.Pool, viewer, post int64) (bool, error) {
	var allowed bool
	err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM social_posts p`+pollJoin+`
	 WHERE p.id=$2 AND poll.closes_at<=statement_timestamp() AND poll.closes_at>statement_timestamp()-interval '7 days'
	 AND ballot.user_id IS NOT NULL AND `+visiblePostSQL+`)`, viewer, post).Scan(&allowed)
	return allowed, err
}

func (s *Service) votePoll(ctx context.Context, viewer, post int64, input pollVote) error {
	if len(input.Choices) < 1 || len(input.Choices) > 5 || input.Version == nil || *input.Version < 0 {
		return httpapi.BadRequest("invalid_poll_vote", "Выберите подходящие варианты")
	}
	slices.Sort(input.Choices)
	if len(slices.Compact(slices.Clone(input.Choices))) != len(input.Choices) || input.Choices[0] < 1 {
		return httpapi.BadRequest("invalid_poll_vote", "Выберите подходящие варианты")
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var id int64
		err := tx.QueryRow(ctx, `SELECT p.id FROM social_posts p JOIN social_post_polls poll ON poll.post_id=p.id
		  WHERE p.id=$2 AND `+visiblePostSQL+` FOR SHARE OF p`, viewer, post).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Опрос не найден")
		}
		if err != nil {
			return err
		}
		// Compare the deadline in a fresh statement after acquiring the per-poll lock.
		if err := tx.QueryRow(ctx, `SELECT post_id FROM social_post_polls WHERE post_id=$1 FOR UPDATE`, post).Scan(&id); err != nil {
			return err
		}
		var optionCount, version int
		var multiple, closed bool
		var closesAt *time.Time
		var current []int16
		err = tx.QueryRow(ctx, `SELECT cardinality(poll.options),poll.multiple,poll.closes_at,
		  coalesce(poll.closes_at<=clock_timestamp(),false),coalesce(ballot.version,0),ballot.choices
		  FROM social_posts p`+pollJoin+` WHERE p.id=$2 AND `+visiblePostSQL, viewer, post).
			Scan(&optionCount, &multiple, &closesAt, &closed, &version, &current)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Опрос не найден")
		}
		if err != nil {
			return err
		}
		if int(input.Choices[len(input.Choices)-1]) > optionCount || !multiple && len(input.Choices) != 1 {
			return httpapi.BadRequest("invalid_poll_vote", "Выберите подходящие варианты")
		}
		if slices.Equal(current, input.Choices) {
			return nil
		}
		if closed || (closesAt == nil && version > 0) {
			return httpapi.Conflict("poll_vote_locked", "Голосование закрыто для изменений")
		}
		if *input.Version != version {
			return httpapi.Conflict("poll_vote_changed", "Выбор уже изменился на другом устройстве")
		}
		_, err = tx.Exec(ctx, `INSERT INTO social_poll_ballots (post_id,user_id,choices,version) VALUES($1,$2,$3,1)
		   ON CONFLICT (post_id,user_id) DO UPDATE SET choices=excluded.choices,version=social_poll_ballots.version+1`,
			post, viewer, input.Choices)
		if err != nil || s.delivery == nil || version != 0 || closesAt == nil {
			return err
		}
		return QueuePollClosed(ctx, tx, s.delivery, viewer, post, *closesAt)
	})
}

func (h *Handler) pollVote(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	viewer, _ := auth.UserFrom(r.Context())
	id, err := postRequestID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var input pollVote
	if err := httpapi.DecodeJSON(w, r, &input, 1024); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.votePoll(r.Context(), viewer.ID, id, input); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	post, err := h.service.byID(r.Context(), id, viewer.ID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, post.Poll)
}

func (s *Service) pollResults(ctx context.Context, viewer int64, ids []int64) (map[string]json.RawMessage, error) {
	rows, err := s.pool.Query(ctx, `SELECT p.id,`+pollProjection+` FROM social_posts p`+pollJoin+`
	 WHERE p.id=ANY($2::bigint[]) AND poll.post_id IS NOT NULL AND `+visiblePostSQL, viewer, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	results := make(map[string]json.RawMessage, len(ids))
	for rows.Next() {
		var id int64
		var poll json.RawMessage
		if err := rows.Scan(&id, &poll); err != nil {
			return nil, err
		}
		results[itoa(id)] = poll
	}
	return results, rows.Err()
}

func (h *Handler) pollResults(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	viewer, _ := auth.UserFrom(r.Context())
	values := strings.Split(r.URL.Query().Get("ids"), ",")
	if len(values) > 20 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_poll_ids", "Укажите до 20 опросов"))
		return
	}
	ids := make([]int64, 0, len(values))
	for _, value := range values {
		id, err := strconv.ParseInt(value, 10, 64)
		if err != nil || id <= 0 {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_poll_ids", "Некорректный номер опроса"))
			return
		}
		ids = append(ids, id)
	}
	results, err := h.service.pollResults(r.Context(), viewer.ID, ids)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, results)
}

type pollVoter struct {
	ID   int64  `json:"id,string"`
	Name string `json:"name"`
}

// An inaccessible or anonymous poll yields no voter rows, even for its author.
func (s *Service) pollVoters(ctx context.Context, viewer, post, after int64, option int) ([]pollVoter, error) {
	rows, err := s.pool.Query(ctx, `WITH allowed AS MATERIALIZED (
	  SELECT poll.post_id FROM social_posts p`+pollJoin+`
	  WHERE p.id=$2 AND `+visiblePostSQL+` AND `+pollVotersSQL+` AND $3::smallint<=cardinality(poll.options)
	)
	SELECT u.id,u.public_name FROM allowed a JOIN social_poll_ballots v ON v.post_id=a.post_id JOIN users u ON u.id=v.user_id
	WHERE $3::smallint=ANY(v.choices) AND u.id>$4 AND u.status='active'
	  AND NOT EXISTS (SELECT 1 FROM social_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$1))
	ORDER BY u.id LIMIT 21`, viewer, post, int16(option), after)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]pollVoter, 0, 21)
	for rows.Next() {
		var v pollVoter
		if err := rows.Scan(&v.ID, &v.Name); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (h *Handler) pollVoters(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	viewer, _ := auth.UserFrom(r.Context())
	id, err := postRequestID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	params := r.URL.Query()
	option, err := strconv.Atoi(params.Get("option"))
	if err != nil || option < 1 || option > 5 {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_poll_option", "Некорректный вариант"))
		return
	}
	after, err := cursorID(params.Get("after"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	voters, err := h.service.pollVoters(r.Context(), viewer.ID, id, after, option)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if len(voters) > 20 {
		voters = voters[:20]
		cursor := itoa(voters[19].ID)
		next = &cursor
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"items": voters, "next_after": next})
}
