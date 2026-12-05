package work

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

// Offer is one person's bid for a task.
type Offer struct {
	ID         int64
	TaskID     int64
	AuthorID   int64
	AuthorName string
	PriceMinor *int64
	Days       *int
	Message    string
	State      string
	CreatedAt  time.Time
	Telegram   *string
	Mine       bool
}

type NewOffer struct {
	PriceMinor *int64
	Days       *int
	Message    string
}

// Offer records a bid. Only a person who is not the author and not already
// chosen may offer, and only while the task is open.
func (s *Service) Offer(ctx context.Context, authorID, taskID int64, input NewOffer) (Offer, error) {
	input.Message = strings.TrimSpace(input.Message)
	if len([]rune(input.Message)) < 5 || len([]rune(input.Message)) > 1000 {
		return Offer{}, httpapi.Validation(map[string]string{"message": "Сообщение от 5 до 1000 символов"}, "Проверьте поля")
	}
	if input.PriceMinor != nil && *input.PriceMinor < 0 {
		return Offer{}, httpapi.Validation(map[string]string{"price": "Цена не может быть отрицательной"}, "Проверьте поля")
	}
	if input.Days != nil && (*input.Days < 1 || *input.Days > 365) {
		return Offer{}, httpapi.Validation(map[string]string{"days": "Срок от 1 до 365 дней"}, "Проверьте поля")
	}

	var id int64
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		if task.authorID == authorID {
			return httpapi.BadRequest("own_task", "Нельзя откликнуться на своё задание")
		}
		if task.state != StateOpen {
			return httpapi.Conflict("task_closed", "Задание уже не принимает отклики")
		}
		if err := requireTelegramUsername(ctx, tx, authorID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`INSERT INTO work_offers (task_id, author_id, price_minor, days, message_sealed, key_id)
			 VALUES ($1, $2, $3, $4, ''::bytea, 'pending') RETURNING id`,
			taskID, authorID, input.PriceMinor, input.Days,
		).Scan(&id); err != nil {
			// The live-offer index makes a second active offer a conflict.
			if isUniqueViolation(err) {
				return httpapi.Conflict("offer_exists", "Вы уже откликнулись на это задание")
			}
			return err
		}
		sealed, err := s.content.SealString(input.Message, offerAAD(id, authorID))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_offers SET message_sealed = $2, key_id = $3 WHERE id = $1`,
			id, sealed.Ciphertext, sealed.KeyID,
		); err != nil {
			return err
		}
		if err := recordEvent(ctx, tx, taskID, authorID, "offered", ""); err != nil {
			return err
		}
		return s.notifyNewOffer(ctx, tx, task.authorID, authorID, taskID)
	})
	if err != nil {
		return Offer{}, err
	}
	return s.offerByID(ctx, authorID, id)
}

// Withdraw removes the viewer's live offer while the task is still open.
func (s *Service) Withdraw(ctx context.Context, authorID, taskID int64) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		if task.state != StateOpen {
			return httpapi.Conflict("task_closed", "Задание уже не принимает отклики")
		}
		tag, err := tx.Exec(ctx,
			`UPDATE work_offers SET state = 'withdrawn', updated_at = now()
			  WHERE task_id = $1 AND author_id = $2 AND state = 'active'`, taskID, authorID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpapi.NotFound("Отклик не найден")
		}
		return recordEvent(ctx, tx, taskID, authorID, "withdrawn", "")
	})
}

// Offers lists the bids on a task. Only the author sees them.
func (s *Service) Offers(ctx context.Context, viewerID, taskID int64) ([]Offer, error) {
	var authorID int64
	err := s.pool.QueryRow(ctx,
		`SELECT author_id FROM work_tasks WHERE id = $1 AND deleted_at IS NULL`, taskID,
	).Scan(&authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpapi.NotFound("Задание не найдено")
	}
	if err != nil {
		return nil, err
	}
	if authorID != viewerID {
		return nil, httpapi.Forbidden("Отклики видит только автор задания")
	}

	rows, err := s.pool.Query(ctx,
		`SELECT o.id, o.task_id, o.author_id, u.public_name, o.price_minor, o.days,
		        o.message_sealed, o.key_id, o.state, o.created_at, u.username
		   FROM work_offers o JOIN users u ON u.id = o.author_id
		  WHERE o.task_id = $1 AND o.state IN ('active', 'chosen')
		  ORDER BY o.id`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Offer, 0, 8)
	for rows.Next() {
		var offer Offer
		var sealed []byte
		var keyID string
		var username *string
		var createdAt time.Time
		if err := rows.Scan(&offer.ID, &offer.TaskID, &offer.AuthorID, &offer.AuthorName,
			&offer.PriceMinor, &offer.Days, &sealed, &keyID, &offer.State, &createdAt, &username); err != nil {
			return nil, err
		}
		message, err := s.content.OpenString(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, offerAAD(offer.ID, offer.AuthorID))
		if err != nil {
			return nil, err
		}
		offer.Message = message
		offer.CreatedAt = createdAt
		offer.Telegram = telegramURL(username)
		offer.Mine = offer.AuthorID == viewerID
		out = append(out, offer)
	}
	return out, rows.Err()
}

// Assign picks the doer. The task row is locked, so two simultaneous picks
// cannot both succeed: the second sees the new state and is refused.
func (s *Service) Assign(ctx context.Context, authorID, taskID, offerID int64) (Task, error) {
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		if task.authorID != authorID {
			return httpapi.Forbidden("Выбрать исполнителя может только автор")
		}
		if task.state != StateOpen {
			return httpapi.Conflict("task_closed", "Исполнитель уже выбран")
		}
		var offerAuthor int64
		var offerState string
		err = tx.QueryRow(ctx,
			`SELECT author_id, state FROM work_offers WHERE id = $1 AND task_id = $2 FOR UPDATE`,
			offerID, taskID,
		).Scan(&offerAuthor, &offerState)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpapi.NotFound("Отклик не найден")
		}
		if err != nil {
			return err
		}
		if offerState != "active" {
			return httpapi.Conflict("offer_closed", "Отклик уже неактуален")
		}
		if offerAuthor == authorID {
			return httpapi.BadRequest("own_offer", "Нельзя выбрать себя")
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_tasks SET state = 'assigned', assignee_id = $2, version = version + 1, updated_at = now()
			  WHERE id = $1`, taskID, offerAuthor); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_offers SET state = 'chosen', updated_at = now() WHERE id = $1`, offerID); err != nil {
			return err
		}
		// The other offers close: the task has one doer now.
		if _, err := tx.Exec(ctx,
			`UPDATE work_offers SET state = 'declined', updated_at = now()
			  WHERE task_id = $1 AND id <> $2 AND state = 'active'`, taskID, offerID); err != nil {
			return err
		}
		if err := recordEvent(ctx, tx, taskID, authorID, "assigned", ""); err != nil {
			return err
		}
		return s.notifyAssigned(ctx, tx, offerAuthor, authorID, taskID)
	})
	if err != nil {
		return Task{}, err
	}
	return s.Task(ctx, authorID, taskID)
}

// Submit marks the work ready. Only the chosen doer may do it.
func (s *Service) Submit(ctx context.Context, doerID, taskID int64) (Task, error) {
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		if task.assigneeID == nil || *task.assigneeID != doerID {
			return httpapi.Forbidden("Отметить готовность может только исполнитель")
		}
		if task.state != StateAssigned {
			return httpapi.Conflict("task_state", "Задание не в работе")
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_tasks SET state = 'submitted', version = version + 1, updated_at = now()
			  WHERE id = $1`, taskID); err != nil {
			return err
		}
		if err := recordEvent(ctx, tx, taskID, doerID, "submitted", ""); err != nil {
			return err
		}
		return s.notifySubmitted(ctx, tx, task.authorID, doerID, taskID, task.version+1)
	})
	if err != nil {
		return Task{}, err
	}
	return s.Task(ctx, doerID, taskID)
}

// Complete confirms the work. Only the author may confirm; the doer cannot mark
// their own work as accepted.
func (s *Service) Complete(ctx context.Context, authorID, taskID int64) (Task, error) {
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		if task.authorID != authorID {
			return httpapi.Forbidden("Подтвердить работу может только автор")
		}
		if task.state != StateSubmitted {
			return httpapi.Conflict("task_state", "Работа ещё не отмечена готовой")
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_tasks SET state = 'completed', version = version + 1, updated_at = now()
			  WHERE id = $1`, taskID); err != nil {
			return err
		}
		if err := recordEvent(ctx, tx, taskID, authorID, "completed", ""); err != nil {
			return err
		}
		if task.assigneeID != nil {
			return s.notifyCompleted(ctx, tx, *task.assigneeID, authorID, taskID)
		}
		return nil
	})
	if err != nil {
		return Task{}, err
	}
	return s.Task(ctx, authorID, taskID)
}

// RequestRework sends the work back with a reason. The reason is stored as a
// structured event, not as a chat message.
func (s *Service) RequestRework(ctx context.Context, authorID, taskID int64, reason string) (Task, error) {
	reason = strings.TrimSpace(reason)
	if len([]rune(reason)) < 3 || len([]rune(reason)) > 500 {
		return Task{}, httpapi.Validation(map[string]string{"reason": "Причина от 3 до 500 символов"}, "Проверьте поля")
	}
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		if task.authorID != authorID {
			return httpapi.Forbidden("Вернуть на доработку может только автор")
		}
		if task.state != StateSubmitted {
			return httpapi.Conflict("task_state", "Работа ещё не отмечена готовой")
		}
		if _, err := tx.Exec(ctx,
			`UPDATE work_tasks SET state = 'assigned', version = version + 1, updated_at = now()
			  WHERE id = $1`, taskID); err != nil {
			return err
		}
		if err := recordEvent(ctx, tx, taskID, authorID, "rework", reason); err != nil {
			return err
		}
		if task.assigneeID != nil {
			return s.notifyRework(ctx, tx, *task.assigneeID, authorID, taskID, task.version+1)
		}
		return nil
	})
	if err != nil {
		return Task{}, err
	}
	return s.Task(ctx, authorID, taskID)
}

func (s *Service) offerByID(ctx context.Context, viewerID, offerID int64) (Offer, error) {
	var offer Offer
	var sealed []byte
	var keyID string
	var username *string
	if err := s.pool.QueryRow(ctx,
		`SELECT o.id, o.task_id, o.author_id, u.public_name, o.price_minor, o.days,
		        o.message_sealed, o.key_id, o.state, o.created_at, u.username
		   FROM work_offers o JOIN users u ON u.id = o.author_id WHERE o.id = $1`, offerID,
	).Scan(&offer.ID, &offer.TaskID, &offer.AuthorID, &offer.AuthorName, &offer.PriceMinor, &offer.Days,
		&sealed, &keyID, &offer.State, &offer.CreatedAt, &username); err != nil {
		return Offer{}, err
	}
	message, err := s.content.OpenString(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, offerAAD(offer.ID, offer.AuthorID))
	if err != nil {
		return Offer{}, err
	}
	offer.Message = message
	offer.Telegram = telegramURL(username)
	offer.Mine = offer.AuthorID == viewerID
	return offer, nil
}
