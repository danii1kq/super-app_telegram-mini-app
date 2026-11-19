package art

import (
	"context"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

type NewContest struct {
	Title    string    `json:"title"`
	Task     string    `json:"task"`
	EndsAt   time.Time `json:"ends_at"`
	Files    []string  `json:"files"`
	Kind     string    `json:"kind"`
	Palette  []string  `json:"palette"`
	TrackURL string    `json:"track_url"`
}
type Contest struct {
	ID       int64         `json:"id,string"`
	Author   Person        `json:"author"`
	Title    string        `json:"title"`
	Task     string        `json:"task"`
	EndsAt   time.Time     `json:"ends_at"`
	Entries  int           `json:"entries"`
	Ended    bool          `json:"ended"`
	Winner   string        `json:"winner"`
	Files    []ContestFile `json:"files"`
	Kind     string        `json:"kind"`
	Palette  []string      `json:"palette"`
	TrackURL string        `json:"track_url"`
}

func validateEventFormat(c *NewContest) error {
	if c.Kind == "" {
		c.Kind = "classic"
	}
	switch c.Kind {
	case "palette":
		if len(c.Palette) != 5 {
			return httpapi.BadRequest("invalid_palette", "Выберите ровно пять цветов")
		}
		seen := map[string]bool{}
		for i, color := range c.Palette {
			color = strings.ToUpper(color)
			if !hexColor.MatchString(color) || seen[color] {
				return httpapi.BadRequest("invalid_palette", "Выберите пять разных цветов")
			}
			seen[color] = true
			c.Palette[i] = color
		}
	case "music":
		link := []Link{{Label: "Track", URL: c.TrackURL}}
		if err := validateLinks(link); err != nil {
			return httpapi.BadRequest("invalid_track", "Добавьте действительную HTTPS-ссылку на трек")
		}
		c.TrackURL = link[0].URL
	case "classic", "dtiys":
	default:
		return httpapi.BadRequest("invalid_event_kind", "Выберите формат ивента")
	}
	if c.Kind != "palette" {
		c.Palette = []string{}
	}
	if c.Kind != "music" {
		c.TrackURL = ""
	}
	return nil
}

func (s *Service) CreateContest(ctx context.Context, owner int64, c NewContest) (int64, error) {
	c.Title = strings.TrimSpace(c.Title)
	c.Task = strings.TrimSpace(c.Task)
	if c.Title == "" || c.Task == "" || !textOK(c.Title, 100) || !textOK(c.Task, 2000) || c.EndsAt.Before(time.Now().Add(time.Minute)) || c.EndsAt.After(time.Now().Add(90*24*time.Hour)) {
		return 0, httpapi.BadRequest("invalid_contest", "Укажите тему, задание и срок от минуты до 90 дней")
	}
	if err := validateEventFormat(&c); err != nil {
		return 0, err
	}
	var n int64
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO art_contests(author_id,title,task,ends_at,kind,palette,track_url)VALUES($1,$2,$3,$4,$5,$6,$7)RETURNING id`, owner, c.Title, c.Task, c.EndsAt, c.Kind, c.Palette, c.TrackURL).Scan(&n); err != nil {
			return err
		}
		if err := s.attachContestFiles(ctx, tx, owner, n, c.Files); err != nil {
			return err
		}
		if c.Kind == "dtiys" {
			return checkEventReference(ctx, tx, n)
		}
		return nil
	})
	return n, err
}
func (s *Service) Contests(ctx context.Context, viewer, n, before int64) ([]Contest, error) {
	rows, err := s.pool.Query(ctx, `SELECT c.id,u.id,coalesce(nullif(a.settings->>'name',''),u.public_name),coalesce(a.settings->>'avatar',''),c.title,c.task,c.ends_at,c.kind,c.palette,c.track_url,
 (SELECT count(*) FROM art_entries e JOIN art_posts p ON p.id=e.post_id WHERE e.contest_id=c.id AND p.hidden_at IS NULL),c.ends_at<=statement_timestamp(),
 CASE WHEN c.ends_at<=statement_timestamp() THEN coalesce((
 SELECT e.post_id::text FROM art_entries e JOIN art_posts p ON p.id=e.post_id JOIN users eu ON eu.id=e.author_id
 WHERE e.contest_id=c.id AND p.hidden_at IS NULL AND eu.status='active' AND NOT EXISTS(SELECT 1 FROM user_restrictions r WHERE r.user_id=eu.id AND r.kind='ban' AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 ORDER BY (SELECT count(*) FROM art_votes v WHERE v.contest_id=c.id AND v.post_id=e.post_id) DESC,p.created_at,p.id LIMIT 1),'') ELSE '' END
 FROM art_contests c JOIN users u ON u.id=c.author_id LEFT JOIN art_profiles a ON a.user_id=u.id
 WHERE `+visibleUser+` AND ($2::bigint=0 OR c.id=$2) AND ($3::bigint=0 OR c.id<$3) ORDER BY c.id DESC LIMIT 21`, viewer, n, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Contest{}
	ids := []int64{}
	for rows.Next() {
		var c Contest
		c.Files = []ContestFile{}
		if err = rows.Scan(&c.ID, &c.Author.ID, &c.Author.Name, &c.Author.Avatar, &c.Title, &c.Task, &c.EndsAt, &c.Kind, &c.Palette, &c.TrackURL, &c.Entries, &c.Ended, &c.Winner); err != nil {
			return nil, err
		}
		items = append(items, c)
		ids = append(ids, c.ID)
	}
	err = rows.Err()
	rows.Close()
	if err != nil || len(items) == 0 {
		return items, err
	}
	files, err := s.pool.Query(ctx, `SELECT id,contest_id,name,mime,size_bytes FROM art_contest_files WHERE contest_id=ANY($1) ORDER BY id`, ids)
	if err != nil {
		return nil, err
	}
	defer files.Close()
	indices := map[int64]int{}
	for i, c := range items {
		indices[c.ID] = i
	}
	for files.Next() {
		var file ContestFile
		var contest int64
		if err = files.Scan(&file.ID, &contest, &file.Name, &file.Mime, &file.Size); err != nil {
			return nil, err
		}
		i := indices[contest]
		items[i].Files = append(items[i].Files, file)
	}
	return items, files.Err()
}
func (s *Service) ContestAction(ctx context.Context, viewer, n, post int64, vote bool) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, viewer); err != nil {
			return err
		}
		var end time.Time
		if err := tx.QueryRow(ctx, `SELECT c.ends_at FROM art_contests c JOIN users u ON u.id=c.author_id
 WHERE c.id=$2 AND `+visibleUser+` FOR UPDATE OF c`, viewer, n).Scan(&end); err != nil {
			return notFound(err, "Конкурс не найден")
		}
		var owner int64
		if err := tx.QueryRow(ctx, `SELECT p.author_id FROM art_posts p JOIN users u ON u.id=p.author_id
 WHERE p.id=$2 AND `+VisiblePostSQL+` FOR SHARE OF p`, viewer, post).Scan(&owner); err != nil {
			return notFound(err, "Работа не найдена")
		}
		var ended bool
		if err := tx.QueryRow(ctx, `SELECT $1::timestamptz<=clock_timestamp()`, end).Scan(&ended); err != nil {
			return err
		}
		if ended {
			return httpapi.Conflict("contest_ended", "Конкурс завершён")
		}
		if vote {
			if owner == viewer {
				return httpapi.BadRequest("self_vote", "Выберите работу другого автора")
			}
			var entered bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_entries WHERE contest_id=$1 AND post_id=$2)`, n, post).Scan(&entered); err != nil {
				return err
			}
			if !entered {
				return httpapi.NotFound("Работа не участвует в конкурсе")
			}
			_, err := tx.Exec(ctx, `INSERT INTO art_votes(contest_id,post_id,user_id)VALUES($1,$2,$3) ON CONFLICT(contest_id,user_id)DO UPDATE SET post_id=excluded.post_id`, n, post, viewer)
			return err
		}
		if owner != viewer {
			return httpapi.Forbidden("Можно отправить только свою работу")
		}
		var other bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_entries WHERE contest_id=$1 AND author_id=$2 AND post_id<>$3)`, n, viewer, post).Scan(&other); err != nil {
			return err
		}
		if other {
			return httpapi.Conflict("entry_exists", "Твоя работа уже участвует в этом конкурсе")
		}
		_, err := tx.Exec(ctx, `INSERT INTO art_entries(contest_id,post_id,author_id)VALUES($1,$2,$3)ON CONFLICT(contest_id,author_id)DO NOTHING`, n, post, viewer)
		return err
	})
}
