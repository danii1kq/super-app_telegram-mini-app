package work

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/danii1kq/srunal/internal/platform/secure"
)

var telegramUsernamePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{4,31}$`)

func telegramUsernameOK(username string) bool {
	return telegramUsernamePattern.MatchString(username)
}

// telegramURL builds a t.me link only for a real username shape. A stored value
// that is not a username must never become a link.
func telegramURL(username *string) *string {
	if username == nil || !telegramUsernameOK(*username) {
		return nil
	}
	value := "https://t.me/" + *username
	return &value
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// SetDelivery gives the service the cipher the outbox payloads are sealed with.
func (s *Service) SetDelivery(cipher *secure.Cipher) { s.delivery = cipher }

type notice struct {
	Text       string `json:"text"`
	ButtonURL  string `json:"button_url"`
	ButtonText string `json:"button_text"`
}

func NoticeAAD(userID int64, dedupeKey string) string {
	return "work_notice:" + strconv.FormatInt(userID, 10) + ":" + dedupeKey
}

// enqueueNotice writes one outbox row inside the caller's transaction. The
// dedupe key makes a repeated action a no-op instead of a second message.
func (s *Service) enqueueNotice(ctx context.Context, tx pgx.Tx, userID int64, kind, dedupeKey string, body notice) error {
	if s.delivery == nil {
		// No delivery key: the action still works, it is just quiet.
		return nil
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	sealed, err := s.delivery.Seal(payload, NoticeAAD(userID, dedupeKey))
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx,
		`INSERT INTO notification_delivery (user_id, kind, payload_sealed, payload_key_id, dedupe_key)
		 VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
		userID, kind, sealed.Ciphertext, sealed.KeyID, dedupeKey,
	)
	return err
}

// notificationsEnabled reads the general switch. A missing row means defaults,
// which are on.
func (s *Service) notificationsEnabled(ctx context.Context, tx pgx.Tx, userID int64) (bool, error) {
	var enabled bool
	err := tx.QueryRow(ctx, `SELECT bot_notifications_opt_in FROM user_settings WHERE user_id = $1`, userID).Scan(&enabled)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return true, nil
		}
		return false, err
	}
	return enabled, nil
}

func (s *Service) displayName(ctx context.Context, tx pgx.Tx, userID int64) (string, error) {
	var name string
	err := tx.QueryRow(ctx, `SELECT public_name FROM users WHERE id = $1`, userID).Scan(&name)
	return name, err
}

func (s *Service) notifyNewOffer(ctx context.Context, tx pgx.Tx, authorID, offerAuthorID, taskID int64) error {
	enabled, err := s.notificationsEnabled(ctx, tx, authorID)
	if err != nil || !enabled {
		return err
	}
	name, err := s.displayName(ctx, tx, offerAuthorID)
	if err != nil {
		return err
	}
	return s.enqueueNotice(ctx, tx, authorID, "work.offer",
		"work_offer:"+strconv.FormatInt(taskID, 10)+":"+strconv.FormatInt(offerAuthorID, 10),
		notice{
			Text:       "SruWork: " + name + " откликнулся на ваше задание. Откройте приложение, чтобы посмотреть предложение.",
			ButtonURL:  "/apps/work/task/" + strconv.FormatInt(taskID, 10),
			ButtonText: "Открыть задание",
		})
}

func (s *Service) notifyAssigned(ctx context.Context, tx pgx.Tx, doerID, authorID, taskID int64) error {
	enabled, err := s.notificationsEnabled(ctx, tx, doerID)
	if err != nil || !enabled {
		return err
	}
	name, err := s.displayName(ctx, tx, authorID)
	if err != nil {
		return err
	}
	return s.enqueueNotice(ctx, tx, doerID, "work.assigned",
		"work_assigned:"+strconv.FormatInt(taskID, 10)+":"+strconv.FormatInt(doerID, 10),
		notice{
			Text:       "SruWork: " + name + " выбрал вас исполнителем. Напишите ему в Telegram, чтобы согласовать детали.",
			ButtonURL:  "/apps/work/task/" + strconv.FormatInt(taskID, 10),
			ButtonText: "Открыть задание",
		})
}

func (s *Service) notifySubmitted(ctx context.Context, tx pgx.Tx, authorID, doerID, taskID int64, version int) error {
	enabled, err := s.notificationsEnabled(ctx, tx, authorID)
	if err != nil || !enabled {
		return err
	}
	name, err := s.displayName(ctx, tx, doerID)
	if err != nil {
		return err
	}
	return s.enqueueNotice(ctx, tx, authorID, "work.submitted",
		"work_submitted:"+strconv.FormatInt(taskID, 10)+":"+strconv.FormatInt(authorID, 10)+":"+strconv.Itoa(version),
		notice{
			Text:       "SruWork: " + name + " отметил работу готовой. Проверьте результат.",
			ButtonURL:  "/apps/work/task/" + strconv.FormatInt(taskID, 10),
			ButtonText: "Открыть задание",
		})
}

func (s *Service) notifyCompleted(ctx context.Context, tx pgx.Tx, doerID, authorID, taskID int64) error {
	enabled, err := s.notificationsEnabled(ctx, tx, doerID)
	if err != nil || !enabled {
		return err
	}
	name, err := s.displayName(ctx, tx, authorID)
	if err != nil {
		return err
	}
	return s.enqueueNotice(ctx, tx, doerID, "work.completed",
		"work_completed:"+strconv.FormatInt(taskID, 10)+":"+strconv.FormatInt(doerID, 10),
		notice{
			Text:       "SruWork: " + name + " подтвердил выполнение задания. Спасибо за работу!",
			ButtonURL:  "/apps/work/task/" + strconv.FormatInt(taskID, 10),
			ButtonText: "Открыть задание",
		})
}

func (s *Service) notifyRework(ctx context.Context, tx pgx.Tx, doerID, authorID, taskID int64, version int) error {
	enabled, err := s.notificationsEnabled(ctx, tx, doerID)
	if err != nil || !enabled {
		return err
	}
	name, err := s.displayName(ctx, tx, authorID)
	if err != nil {
		return err
	}
	return s.enqueueNotice(ctx, tx, doerID, "work.rework",
		"work_rework:"+strconv.FormatInt(taskID, 10)+":"+strconv.FormatInt(doerID, 10)+":v"+strconv.Itoa(version),
		notice{
			Text:       "SruWork: " + name + " вернул работу на доработку. Откройте задание, чтобы увидеть причину.",
			ButtonURL:  "/apps/work/task/" + strconv.FormatInt(taskID, 10),
			ButtonText: "Открыть задание",
		})
}

// notifyTaskCancelled tells the doer and the live offer authors that the task
// is gone. It never sends to the person who cancelled it.
func (s *Service) notifyTaskCancelled(ctx context.Context, tx pgx.Tx, task lockedTask, actorID int64) error {
	recipients := map[int64]bool{}
	if task.assigneeID != nil && *task.assigneeID != actorID {
		recipients[*task.assigneeID] = true
	}
	rows, err := tx.Query(ctx,
		`SELECT author_id FROM work_offers WHERE task_id = $1 AND state = 'active' AND author_id <> $2`,
		task.id, actorID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		recipients[id] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for userID := range recipients {
		enabled, err := s.notificationsEnabled(ctx, tx, userID)
		if err != nil {
			return err
		}
		if !enabled {
			continue
		}
		if err := s.enqueueNotice(ctx, tx, userID, "work.cancelled",
			"work_cancelled:"+strconv.FormatInt(task.id, 10)+":"+strconv.FormatInt(userID, 10),
			notice{
				Text:       "SruWork: задание отменено.",
				ButtonURL:  "/apps/work",
				ButtonText: "Открыть SruWork",
			}); err != nil {
			return err
		}
	}
	return nil
}
