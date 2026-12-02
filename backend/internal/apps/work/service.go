// Package work owns SruWork: a board where a customer posts a task and people
// offer to do it.
//
// The rules that matter live here, not in the handler:
//   - only the author sees the offers and picks a doer;
//   - picking is atomic, so two people cannot both be chosen;
//   - only the author confirms completion, only the doer marks it ready;
//   - a result file is readable by the two parties of the task and nobody else;
//   - money is integer minor units and travels as a string.
//
// There is no chat and no escrow: the two sides settle in Telegram, and the app
// records the state of the deal.
package work

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

// Kinds of listing: a request for help, or a person offering their service.
const (
	KindHelp  = "help"
	KindOffer = "offer"
)

const (
	StateOpen      = "open"
	StateAssigned  = "assigned"
	StateSubmitted = "submitted"
	StateCompleted = "completed"
	StateCancelled = "cancelled"
)

// Categories are the first-version set. A drawing is not a document: the
// promotion rules in the web app key off these values.
var categories = map[string]bool{
	"drawing": true, "scheme": true, "modeling": true,
	"calc": true, "docs": true, "slides": true, "other": true,
}

type Service struct {
	pool    *postgres.Pool
	content *secure.Cipher
	// delivery seals notification payloads; it is not the content key.
	delivery *secure.Cipher

	portfolioVisible func(context.Context, int64, int64, *int64) (bool, error)
}

func NewService(pool *postgres.Pool, content *secure.Cipher) *Service {
	return &Service{pool: pool, content: content}
}

func (s *Service) SetPortfolioVisibility(check func(context.Context, int64, int64, *int64) (bool, error)) {
	s.portfolioVisible = check
}

type Portfolio struct {
	Kind   string
	PostID *int64
}

type Task struct {
	ID           int64
	AuthorID     int64
	AuthorName   string
	Title        string
	Category     string
	Kind         string
	Body         string
	Deadline     *time.Time
	BudgetMinor  *int64
	State        string
	AssigneeID   *int64
	AssigneeName *string
	Version      int
	CreatedAt    time.Time
	Offers       int
	Files        int
	Portfolio    *Portfolio
	// Mine is true when the viewer posted it, Assigned is true when the viewer
	// was chosen to do it.
	Mine     bool
	Assigned bool
	// MyOfferID is the viewer's live offer, when there is one.
	MyOfferID *int64
	// TelegramURL of the other side, for the "write in Telegram" button.
	AuthorTelegram   *string
	AssigneeTelegram *string
}

type Deadline struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Date  string `json:"date"`
}

func (s *Service) UpcomingDeadlines(ctx context.Context, userID int64, from, until string) ([]Deadline, error) {
	rows, err := s.pool.Query(ctx, `SELECT id::text, title, to_char(deadline, 'YYYY-MM-DD')
	 FROM work_tasks WHERE deleted_at IS NULL AND state IN ('open','assigned','submitted')
	 AND (author_id=$1 OR assignee_id=$1) AND deadline >= $2::text::date AND deadline < $3::text::date
	 ORDER BY deadline,id LIMIT 5`, userID, from, until)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Deadline, error) {
		var item Deadline
		err := row.Scan(&item.ID, &item.Title, &item.Date)
		return item, err
	})
}

type NewTask struct {
	RequestKey  string
	Title       string
	Category    string
	Body        string
	Deadline    *time.Time
	BudgetMinor *int64
	// Kind is "help" (I need something done) or "offer" (I can do it).
	Kind string

	Portfolio *Portfolio
}

// Create posts a task. The author must have a Telegram username: without one the
// two sides cannot reach each other, which is the whole point of the board.
func (s *Service) Create(ctx context.Context, authorID int64, input NewTask) (Task, error) {
	input.Title = strings.TrimSpace(input.Title)
	input.Body = strings.TrimSpace(input.Body)
	if len([]rune(input.Title)) < 3 || len([]rune(input.Title)) > 120 {
		return Task{}, httpapi.Validation(map[string]string{"title": "Заголовок от 3 до 120 символов"}, "Проверьте поля")
	}
	if !categories[input.Category] {
		return Task{}, httpapi.Validation(map[string]string{"category": "Выберите категорию"}, "Проверьте поля")
	}
	if len([]rune(input.Body)) < 10 || len([]rune(input.Body)) > 4000 {
		return Task{}, httpapi.Validation(map[string]string{"body": "Описание от 10 до 4000 символов"}, "Проверьте поля")
	}
	if input.BudgetMinor != nil && *input.BudgetMinor < 0 {
		return Task{}, httpapi.Validation(map[string]string{"budget": "Бюджет не может быть отрицательным"}, "Проверьте поля")
	}
	if input.Deadline != nil && input.Deadline.Before(time.Now().Add(-24*time.Hour)) {
		return Task{}, httpapi.Validation(map[string]string{"deadline": "Срок уже прошёл"}, "Проверьте поля")
	}
	if input.Kind == "" {
		input.Kind = KindHelp
	}
	if input.Kind != KindHelp && input.Kind != KindOffer {
		return Task{}, httpapi.Validation(map[string]string{"kind": "Выберите вид объявления"}, "Проверьте поля")
	}
	var portfolioKind *string
	var portfolioPostID *int64
	if p := input.Portfolio; p != nil {
		gallery := p.Kind == "gallery" && p.PostID == nil
		post := p.Kind == "post" && p.PostID != nil && *p.PostID > 0
		if input.Kind != KindOffer || s.portfolioVisible == nil || (!gallery && !post) {
			return Task{}, httpapi.BadRequest("invalid_portfolio", "Выберите свою работу или галерею SruArt")
		}
		visible, err := s.portfolioVisible(ctx, authorID, authorID, p.PostID)
		if err != nil {
			return Task{}, err
		}
		if !visible {
			return Task{}, httpapi.BadRequest("invalid_portfolio", "Работа или галерея недоступна")
		}
		portfolioKind, portfolioPostID = &p.Kind, p.PostID
	}

	var id int64
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := requireTelegramUsername(ctx, tx, authorID); err != nil {
			return err
		}
		err := tx.QueryRow(ctx,
			`INSERT INTO work_tasks (author_id, title, category, kind, body_sealed, key_id, deadline, budget_minor, portfolio_kind, portfolio_post_id, request_key)
			 VALUES ($1, $2, $3, $4, ''::bytea, 'pending', $5, $6, $7, $8, nullif($9, '')::uuid)
			 ON CONFLICT (author_id, request_key) WHERE request_key IS NOT NULL DO NOTHING RETURNING id`,
			authorID, input.Title, input.Category, input.Kind, input.Deadline, input.BudgetMinor, portfolioKind, portfolioPostID, input.RequestKey,
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return tx.QueryRow(ctx, `SELECT id FROM work_tasks WHERE author_id=$1 AND request_key=$2`, authorID, input.RequestKey).Scan(&id)
		}
		if err != nil {
			return err
		}
		sealed, err := s.content.SealString(input.Body, bodyAAD(id, authorID))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_tasks SET body_sealed = $2, key_id = $3 WHERE id = $1`,
			id, sealed.Ciphertext, sealed.KeyID,
		); err != nil {
			return err
		}
		return recordEvent(ctx, tx, id, authorID, "created", "")
	})
	if err != nil {
		return Task{}, err
	}
	return s.Task(ctx, authorID, id)
}

// requireTelegramUsername refuses an action that leaves the other side with no
// way to write. The message says what to do, not just "no".
func requireTelegramUsername(ctx context.Context, tx pgx.Tx, userID int64) error {
	var username string
	if err := tx.QueryRow(ctx,
		`SELECT coalesce(username, '') FROM users WHERE id = $1 AND status = 'active'`, userID,
	).Scan(&username); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Пользователь не найден")
		}
		return err
	}
	if !telegramUsernameOK(username) {
		return httpapi.Validation(map[string]string{
			"username": "Добавьте имя пользователя в Telegram, чтобы с вами могли связаться",
		}, "Нужен username в Telegram")
	}
	return nil
}

// Task returns one task with the viewer's standing on it.
func (s *Service) Task(ctx context.Context, viewerID, taskID int64) (Task, error) {
	var task Task
	var sealed []byte
	var keyID string
	var authorUsername, assigneeUsername *string
	var portfolioKind *string
	var portfolioPostID *int64
	err := s.pool.QueryRow(ctx,
		`SELECT t.id, t.author_id, author.public_name, t.title, t.category, t.kind, t.body_sealed, t.key_id,
		        t.deadline, t.budget_minor, t.state, t.assignee_id, assignee.public_name,
		        t.version, t.created_at,
		        (SELECT count(*) FROM work_offers o WHERE o.task_id = t.id AND o.state = 'active'),
		        (SELECT count(*) FROM work_files f WHERE f.task_id = t.id),
		        author.username, assignee.username,
		        (SELECT o.id FROM work_offers o WHERE o.task_id = t.id AND o.author_id = $1 AND o.state = 'active'),
		        t.portfolio_kind, t.portfolio_post_id
		   FROM work_tasks t
		   JOIN users author ON author.id = t.author_id
		   LEFT JOIN users assignee ON assignee.id = t.assignee_id
		  WHERE t.id = $2 AND t.deleted_at IS NULL`, viewerID, taskID,
	).Scan(&task.ID, &task.AuthorID, &task.AuthorName, &task.Title, &task.Category, &task.Kind, &sealed, &keyID,
		&task.Deadline, &task.BudgetMinor, &task.State, &task.AssigneeID, &task.AssigneeName,
		&task.Version, &task.CreatedAt, &task.Offers, &task.Files,
		&authorUsername, &assigneeUsername, &task.MyOfferID, &portfolioKind, &portfolioPostID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Task{}, httpapi.NotFound("Задание не найдено")
	}
	if err != nil {
		return Task{}, err
	}
	body, err := s.content.OpenString(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, bodyAAD(task.ID, task.AuthorID))
	if err != nil {
		return Task{}, err
	}
	task.Body = body
	task.Mine = task.AuthorID == viewerID
	task.Assigned = task.AssigneeID != nil && *task.AssigneeID == viewerID
	task.AuthorTelegram = telegramURL(authorUsername)
	task.AssigneeTelegram = telegramURL(assigneeUsername)
	if portfolioKind != nil {
		task.Portfolio = &Portfolio{Kind: *portfolioKind, PostID: portfolioPostID}
	}
	return task, nil
}

// List returns the open board, newest first, optionally filtered by category and
// a title search. The body is not opened here: a card shows the title.
func (s *Service) List(ctx context.Context, viewerID int64, kind, category, query string, beforeID int64, limit int) ([]Task, error) {
	if limit <= 0 || limit > 51 {
		limit = 20
	}
	if category != "" && !categories[category] {
		return nil, httpapi.Validation(map[string]string{"category": "Неизвестная категория"}, "Проверьте поля")
	}
	// An unknown kind is a client bug, not a silent empty board.
	if kind != "" && kind != KindHelp && kind != KindOffer {
		return nil, httpapi.Validation(map[string]string{"kind": "Неизвестный вид объявления"}, "Проверьте поля")
	}
	rows, err := s.pool.Query(ctx,
		`SELECT t.id, t.author_id, author.public_name, t.title, t.category, t.kind,
		        t.deadline, t.budget_minor, t.state, t.assignee_id, t.version, t.created_at,
		        (SELECT count(*) FROM work_offers o WHERE o.task_id = t.id AND o.state = 'active'),
		        (SELECT count(*) FROM work_files f WHERE f.task_id = t.id),
		        (SELECT o.id FROM work_offers o WHERE o.task_id = t.id AND o.author_id = $1 AND o.state = 'active')
		   FROM work_tasks t
		   JOIN users author ON author.id = t.author_id
		  WHERE t.deleted_at IS NULL AND t.state = 'open'
		    AND ($2 = '' OR t.kind = $2)
		    AND ($3 = '' OR t.category = $3)
		    AND ($4 = '' OR t.title ILIKE '%' || $4 || '%')
		    AND ($5::bigint = 0 OR t.id < $5)
		  ORDER BY t.id DESC
		  LIMIT $6`, viewerID, kind, category, query, beforeID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Task, 0, limit)
	for rows.Next() {
		var task Task
		if err := rows.Scan(&task.ID, &task.AuthorID, &task.AuthorName, &task.Title, &task.Category, &task.Kind,
			&task.Deadline, &task.BudgetMinor, &task.State, &task.AssigneeID, &task.Version, &task.CreatedAt,
			&task.Offers, &task.Files, &task.MyOfferID); err != nil {
			return nil, err
		}
		task.Mine = task.AuthorID == viewerID
		out = append(out, task)
	}
	return out, rows.Err()
}

// MyTasks returns the tasks the viewer posted and the ones they were chosen for.
func (s *Service) MyTasks(ctx context.Context, viewerID int64, asDoer bool) ([]Task, error) {
	condition := "t.author_id = $1"
	if asDoer {
		condition = "t.assignee_id = $1"
	}
	rows, err := s.pool.Query(ctx,
		`SELECT t.id, t.author_id, author.public_name, t.title, t.category, t.kind,
		        t.deadline, t.budget_minor, t.state, t.assignee_id, t.version, t.created_at,
		        (SELECT count(*) FROM work_offers o WHERE o.task_id = t.id AND o.state = 'active'),
		        (SELECT count(*) FROM work_files f WHERE f.task_id = t.id),
		        NULL::bigint
		   FROM work_tasks t
		   JOIN users author ON author.id = t.author_id
		  WHERE t.deleted_at IS NULL AND `+condition+`
		  ORDER BY t.id DESC LIMIT 100`, viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Task, 0, 16)
	for rows.Next() {
		var task Task
		if err := rows.Scan(&task.ID, &task.AuthorID, &task.AuthorName, &task.Title, &task.Category, &task.Kind,
			&task.Deadline, &task.BudgetMinor, &task.State, &task.AssigneeID, &task.Version, &task.CreatedAt,
			&task.Offers, &task.Files, &task.MyOfferID); err != nil {
			return nil, err
		}
		task.Mine = task.AuthorID == viewerID
		task.Assigned = task.AssigneeID != nil && *task.AssigneeID == viewerID
		out = append(out, task)
	}
	return out, rows.Err()
}

// Cancel closes a task. The author may cancel at any open or assigned state; the
// doer may step back from an assigned one.
func (s *Service) Cancel(ctx context.Context, viewerID, taskID int64, reason string) error {
	reason = strings.TrimSpace(reason)
	if len([]rune(reason)) > 500 {
		return httpapi.Validation(map[string]string{"reason": "Слишком длинная причина"}, "Проверьте поля")
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		if task.state == StateCompleted || task.state == StateCancelled {
			return httpapi.Conflict("task_closed", "Задание уже закрыто")
		}
		isAuthor := task.authorID == viewerID
		isDoer := task.assigneeID != nil && *task.assigneeID == viewerID
		if !isAuthor && !isDoer {
			return httpapi.Forbidden("Нет доступа к заданию")
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_tasks SET state = 'cancelled', version = version + 1, updated_at = now()
			  WHERE id = $1`, taskID); err != nil {
			return err
		}
		if err := recordEvent(ctx, tx, taskID, viewerID, "cancelled", reason); err != nil {
			return err
		}
		// Everyone who offered learns the task is gone; the row is not deleted so
		// the history stays readable.
		return s.notifyTaskCancelled(ctx, tx, task, viewerID)
	})
}

func bodyAAD(taskID, authorID int64) string {
	return "work_task:" + strconv.FormatInt(taskID, 10) + ":author:" + strconv.FormatInt(authorID, 10)
}

func offerAAD(offerID, authorID int64) string {
	return "work_offer:" + strconv.FormatInt(offerID, 10) + ":author:" + strconv.FormatInt(authorID, 10)
}

func fileAAD(fileID, taskID int64) string {
	return "work_file:" + strconv.FormatInt(fileID, 10) + ":task:" + strconv.FormatInt(taskID, 10)
}

// recordEvent writes one structured history row.
func recordEvent(ctx context.Context, tx pgx.Tx, taskID, actorID int64, kind, note string) error {
	_, err := tx.Exec(ctx,
		`INSERT INTO work_events (task_id, actor_id, kind, note) VALUES ($1, $2, $3, nullif($4, ''))`,
		taskID, actorID, kind, note)
	return err
}

// lockedTask is the row a state change works from.
type lockedTask struct {
	id         int64
	authorID   int64
	assigneeID *int64
	state      string
	version    int
}

func lockTask(ctx context.Context, tx pgx.Tx, taskID int64) (lockedTask, error) {
	var task lockedTask
	err := tx.QueryRow(ctx,
		`SELECT id, author_id, assignee_id, state, version FROM work_tasks
		  WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, taskID,
	).Scan(&task.id, &task.authorID, &task.assigneeID, &task.state, &task.version)
	if errors.Is(err, pgx.ErrNoRows) {
		return lockedTask{}, httpapi.NotFound("Задание не найдено")
	}
	return task, err
}
