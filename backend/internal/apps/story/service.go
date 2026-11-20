package story

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/vision"
	"github.com/jackc/pgx/v5"
)

const retainedMessages = 61

type Message struct {
	Role   string `json:"role"`
	Text   string `json:"text"`
	Effect string `json:"effect,omitempty"`
}

type run struct {
	Messages   []Message `json:"messages"`
	Version    int       `json:"version"`
	Memory     string    `json:"memory"`
	RequestKey string    `json:"request_key"`
}

type snapshot struct {
	Messages  []Message `json:"messages"`
	Version   int       `json:"version"`
	AIEnabled bool      `json:"ai_enabled"`
	AILocal   bool      `json:"ai_local,omitempty"`
}

type generator interface {
	Configured() bool
	Local() bool
	CompleteStory(context.Context, string, string) (json.RawMessage, error)
}

type Service struct {
	pool      *postgres.Pool
	content   *secure.Cipher
	generator generator
	slots     chan struct{}
}

func NewService(pool *postgres.Pool, content *secure.Cipher, generator generator) *Service {
	return &Service{pool: pool, content: content, generator: generator, slots: make(chan struct{}, 2)}
}

func (s *Service) snapshot(save run) snapshot {
	return snapshot{Messages: save.Messages, Version: save.Version, AIEnabled: s.generator.Configured(), AILocal: s.generator.Local()}
}

type rowReader interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func runAAD(userID int64, storyID string) string {
	return fmt.Sprintf("story:run:%d:%s", userID, storyID)
}

func (s *Service) load(ctx context.Context, db rowReader, userID int64, storyID, lang string) (run, error) {
	var sealed secure.Sealed
	err := db.QueryRow(ctx, `SELECT content_key_id, content_sealed FROM story_runs WHERE user_id=$1 AND story_id=$2`, userID, storyID).Scan(&sealed.KeyID, &sealed.Ciphertext)
	if errors.Is(err, pgx.ErrNoRows) {
		return run{Messages: []Message{campaigns[storyID].first(lang)}}, nil
	}
	if err != nil {
		return run{}, err
	}
	raw, err := s.content.Open(sealed, runAAD(userID, storyID))
	if err != nil {
		return run{}, err
	}
	var save run
	if err := json.Unmarshal(raw, &save); err != nil {
		return run{}, err
	}
	return save, nil
}

func (s *Service) turn(ctx context.Context, userID int64, storyID, key string, input turnRequest) (run, error) {
	if !s.generator.Configured() {
		return run{}, &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "story_unavailable", Message: "Ведущий пока не подключён"}
	}
	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	default:
		return run{}, &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "story_busy", Message: "Места заняты, повтори ход через несколько секунд"}
	}
	lease, err := secure.NewToken(16)
	if err != nil {
		return run{}, err
	}
	save, replay, err := s.reserve(ctx, userID, storyID, key, lease, input)
	if err != nil || replay {
		return save, err
	}

	// Keep a submitted action in progress when the viewer closes or reloads the chat.
	turnCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 32*time.Second)
	defer cancel()
	campaign := campaigns[storyID]
	system, user := campaign.prompt(save, input.Action, input.Lang)
	raw, err := s.generator.CompleteStory(turnCtx, system, user)
	var scene Message
	var memory string
	if err == nil {
		scene, memory, err = campaign.readTurn(raw)
	}

	saveCtx, cancelSave := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancelSave()
	if err != nil {
		if releaseErr := s.finish(saveCtx, userID, storyID, lease, nil); releaseErr != nil {
			return run{}, releaseErr
		}
		if errors.Is(err, vision.ErrBusy) {
			return run{}, &httpapi.Error{Status: http.StatusServiceUnavailable, Code: "story_busy", Message: "Места заняты, повтори ход через несколько секунд"}
		}
		return run{}, &httpapi.Error{Status: http.StatusBadGateway, Code: "story_generation_failed", Message: "Сцена не загрузилась. Можно повторить этот ход"}
	}
	save.Messages = append(save.Messages, Message{Role: "player", Text: input.Action}, scene)
	if len(save.Messages) > retainedMessages {
		save.Messages = save.Messages[len(save.Messages)-retainedMessages:]
	}
	save.Version++
	save.Memory = memory
	save.RequestKey = key
	return save, s.finish(saveCtx, userID, storyID, lease, &save)
}

func (s *Service) reserve(ctx context.Context, userID int64, storyID, key, lease string, input turnRequest) (save run, replay bool, err error) {
	err = s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `INSERT INTO story_turn_limits (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, userID); err != nil {
			return err
		}
		var busy, limited bool
		// One lock per account also coordinates the two saves and different API replicas.
		if err := tx.QueryRow(ctx, `SELECT COALESCE(lease_until > now(), false),
	 COALESCE(last_request_at > now() - interval '2 seconds', false)
	 OR (usage_day=(now() AT TIME ZONE 'UTC')::date AND used>=60)
	 FROM story_turn_limits WHERE user_id=$1 FOR UPDATE`, userID).Scan(&busy, &limited); err != nil {
			return err
		}
		var err error
		save, err = s.load(ctx, tx, userID, storyID, input.Lang)
		if err != nil {
			return err
		}
		if save.RequestKey == key {
			if input.Version != save.Version-1 || save.Messages[len(save.Messages)-2].Text != input.Action {
				return changed()
			}
			replay = true
			return nil
		}
		if save.Version != input.Version {
			return changed()
		}
		if busy {
			return httpapi.Conflict("story_busy", "Предыдущий ход ещё обрабатывается")
		}
		if limited {
			return &httpapi.Error{Status: http.StatusTooManyRequests, Code: "story_rate_limit", Message: "Между ходами нужно не меньше двух секунд. Доступно 60 ходов за сутки UTC"}
		}
		_, err = tx.Exec(ctx, `UPDATE story_turn_limits SET
	 used=CASE WHEN usage_day=(now() AT TIME ZONE 'UTC')::date THEN used+1 ELSE 1 END,
	 usage_day=(now() AT TIME ZONE 'UTC')::date, last_request_at=now(),
	 lease_token=$2, lease_until=now() + interval '45 seconds' WHERE user_id=$1`, userID, lease)
		return err
	})
	return save, replay, err
}

func (s *Service) finish(ctx context.Context, userID int64, storyID, lease string, save *run) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		updated, err := tx.Exec(ctx, `UPDATE story_turn_limits SET lease_token=NULL, lease_until=NULL WHERE user_id=$1 AND lease_token=$2`, userID, lease)
		if err != nil {
			return err
		}
		if updated.RowsAffected() != 1 {
			return changed()
		}
		if save == nil {
			return nil
		}
		raw, err := json.Marshal(save)
		if err != nil {
			return err
		}
		sealed, err := s.content.Seal(raw, runAAD(userID, storyID))
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO story_runs (user_id, story_id, content_key_id, content_sealed)
	 VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, story_id) DO UPDATE SET
	 content_key_id=excluded.content_key_id, content_sealed=excluded.content_sealed`, userID, storyID, sealed.KeyID, sealed.Ciphertext)
		return err
	})
}

func changed() error {
	return httpapi.Conflict("story_changed", "История уже изменилась. Обнови чат перед ходом")
}
