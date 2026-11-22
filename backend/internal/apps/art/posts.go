package art

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

type Post struct {
	ID               int64     `json:"id,string"`
	Author           Person    `json:"author"`
	Title            string    `json:"title"`
	Caption          string    `json:"caption"`
	FeedbackQuestion string    `json:"feedback_question"`
	NSFW             bool      `json:"nsfw"`
	Tags             []string  `json:"tags"`
	Section          string    `json:"section"`
	CreatedAt        time.Time `json:"created_at"`
	Pictures         []Picture `json:"pictures"`
	Likes            int       `json:"likes"`
	Comments         int       `json:"comments"`
	Shares           int64     `json:"shares"`
	Liked            bool      `json:"liked"`
	Saved            bool      `json:"saved"`
	Votes            int       `json:"votes"`
	Voted            bool      `json:"voted"`
}
type NewPost struct {
	Title            string   `json:"title"`
	Caption          string   `json:"caption"`
	FeedbackQuestion string   `json:"feedback_question"`
	NSFW             bool     `json:"nsfw"`
	Tags             []string `json:"tags"`
	Section          string   `json:"section"`
	Pictures         []string `json:"pictures"`
}

func validatePost(p *NewPost) error {
	p.Title = strings.TrimSpace(p.Title)
	p.Caption = strings.TrimSpace(p.Caption)
	p.FeedbackQuestion = strings.TrimSpace(p.FeedbackQuestion)
	if !textOK(p.FeedbackQuestion, 240) {
		return httpapi.BadRequest("invalid_feedback_question", "Вопрос должен быть не длиннее 240 символов")
	}
	if !textOK(p.Title, 160) || !textOK(p.Caption, 2000) || len(p.Pictures) < 1 || len(p.Pictures) > 6 {
		return httpapi.BadRequest("invalid_post", "Добавьте от 1 до 6 изображений. Название до 160 символов, описание до 2000")
	}
	seen := map[string]bool{}
	for _, v := range p.Pictures {
		if _, err := id(v); err != nil {
			return err
		}
		if seen[v] {
			return httpapi.BadRequest("invalid_media", "Изображения не должны повторяться")
		}
		seen[v] = true
	}
	var err error
	p.Tags, err = tags(p.Tags)
	return err
}
func (s *Service) Create(ctx context.Context, owner int64, p NewPost) (int64, error) {
	if err := validatePost(&p); err != nil {
		return 0, err
	}
	var n int64
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		if p.Section != "" {
			var valid bool
			err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_profiles a,jsonb_array_elements(a.settings->'sections') c WHERE a.user_id=$1 AND c->>'id'=$2)`, owner, p.Section).Scan(&valid)
			if err != nil {
				return err
			}
			if !valid {
				return httpapi.BadRequest("invalid_section", "Раздел не найден")
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO art_profiles(user_id)VALUES($1)ON CONFLICT DO NOTHING`, owner); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO art_posts(author_id,title,caption,tags,section,feedback_question,nsfw)VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, owner, p.Title, p.Caption, p.Tags, p.Section, p.FeedbackQuestion, p.NSFW).Scan(&n); err != nil {
			return err
		}
		for position, v := range p.Pictures {
			picture, _ := id(v)
			result, err := tx.Exec(ctx, `UPDATE art_media m SET post_id=$3,position=$4 WHERE m.id=$2 AND m.owner_id=$1 AND m.post_id IS NULL AND NOT EXISTS(
   SELECT 1 FROM art_profiles a WHERE a.user_id=$1 AND $5 IN (a.settings->>'avatar',a.settings->>'banner',a.settings->>'background_image'))`, owner, picture, n, position, v)
			if err != nil {
				return err
			}
			if result.RowsAffected() != 1 {
				return httpapi.BadRequest("invalid_media", "Выберите свои незанятые изображения")
			}
		}
		return nil
	})
	return n, err
}

type FeedFilter struct {
	Mode, Tag, Query, Section     string
	Author, Before, Post, Contest int64
}

func (s *Service) Feed(ctx context.Context, viewer int64, f FeedFilter) ([]Post, error) {
	if f.Contest != 0 {
		var contest int64
		if err := s.pool.QueryRow(ctx, `SELECT c.id FROM art_contests c JOIN users u ON u.id=c.author_id
 WHERE c.id=$2 AND `+visibleUser, viewer, f.Contest).Scan(&contest); err != nil {
			return nil, notFound(err, "Конкурс не найден")
		}
	}
	if f.Mode != "" && f.Mode != "all" && f.Mode != "following" && f.Mode != "saved" {
		return nil, httpapi.BadRequest("invalid_mode", "Выберите ленту")
	}
	if !textOK(f.Query, 80) || !textOK(f.Section, 48) {
		return nil, httpapi.BadRequest("invalid_filter", "Слишком длинный фильтр")
	}
	if f.Tag != "" {
		v, err := tags([]string{f.Tag})
		if err != nil {
			return nil, err
		}
		if len(v) > 0 {
			f.Tag = v[0]
		}
	}
	rows, err := s.pool.Query(ctx, `SELECT p.id,u.id,coalesce(nullif(a.settings->>'name',''),u.public_name),coalesce(a.settings->>'avatar',''),
 EXISTS(SELECT 1 FROM art_follows WHERE follower_id=$1 AND author_id=u.id),p.title,p.caption,p.tags,p.section,p.created_at,p.feedback_question,p.nsfw,p.shares,
 (SELECT count(*) FROM art_likes WHERE post_id=p.id), (SELECT count(*) FROM art_comments WHERE post_id=p.id AND hidden_at IS NULL),
 EXISTS(SELECT 1 FROM art_likes WHERE post_id=p.id AND user_id=$1),EXISTS(SELECT 1 FROM art_saves WHERE post_id=p.id AND user_id=$1),
 (SELECT count(*) FROM art_votes WHERE post_id=p.id AND contest_id=$9),EXISTS(SELECT 1 FROM art_votes WHERE post_id=p.id AND contest_id=$9 AND user_id=$1)
 FROM art_posts p JOIN users u ON u.id=p.author_id LEFT JOIN art_profiles a ON a.user_id=u.id
 WHERE `+VisiblePostSQL+` AND ($2::bigint=0 OR p.id<$2) AND ($3::bigint=0 OR u.id=$3) AND ($4::bigint=0 OR p.id=$4)
 AND ($5='' OR $5=ANY(p.tags)) AND ($6='' OR position(lower($6) in lower(p.title||' '||p.caption||' '||array_to_string(p.tags,' ')))>0)
 AND ($7='' OR p.section=$7) AND ($9::bigint=0 OR EXISTS(
 SELECT 1 FROM art_entries e JOIN art_contests c ON c.id=e.contest_id JOIN users u ON u.id=c.author_id
 WHERE e.post_id=p.id AND e.contest_id=$9 AND `+visibleUser+`))
 AND ($8 NOT IN ('following','saved') OR ($8='following' AND EXISTS(SELECT 1 FROM art_follows WHERE author_id=u.id AND follower_id=$1))
 OR ($8='saved' AND EXISTS(SELECT 1 FROM art_saves WHERE post_id=p.id AND user_id=$1)))
 ORDER BY p.id DESC LIMIT 21`, viewer, f.Before, f.Author, f.Post, f.Tag, f.Query, f.Section, f.Mode, f.Contest)
	if err != nil {
		return nil, err
	}
	posts := []Post{}
	ids := []int64{}
	for rows.Next() {
		var p Post
		p.Pictures = []Picture{}
		if err = rows.Scan(&p.ID, &p.Author.ID, &p.Author.Name, &p.Author.Avatar, &p.Author.Following, &p.Title, &p.Caption, &p.Tags, &p.Section, &p.CreatedAt, &p.FeedbackQuestion, &p.NSFW, &p.Shares, &p.Likes, &p.Comments, &p.Liked, &p.Saved, &p.Votes, &p.Voted); err != nil {
			rows.Close()
			return nil, err
		}
		posts = append(posts, p)
		ids = append(ids, p.ID)
	}
	err = rows.Err()
	rows.Close()
	if err != nil || len(ids) == 0 {
		return posts, err
	}
	images, err := s.pool.Query(ctx, `SELECT id,post_id,width,height,position FROM art_media WHERE post_id=ANY($1) ORDER BY position`, ids)
	if err != nil {
		return nil, err
	}
	defer images.Close()
	byID := map[int64]int{}
	for i, p := range posts {
		byID[p.ID] = i
	}
	for images.Next() {
		var p Picture
		var n int64
		if err = images.Scan(&p.ID, &n, &p.Width, &p.Height, &p.Position); err != nil {
			return nil, err
		}
		i := byID[n]
		posts[i].Pictures = append(posts[i].Pictures, p)
	}
	return posts, images.Err()
}
func (s *Service) Post(ctx context.Context, viewer, n int64) (Post, error) {
	posts, err := s.Feed(ctx, viewer, FeedFilter{Post: n})
	if err != nil {
		return Post{}, err
	}
	if len(posts) == 0 {
		return Post{}, httpapi.NotFound("Работа не найдена")
	}
	return posts[0], nil
}
func (s *Service) visiblePost(ctx context.Context, viewer, n int64) error {
	var ok bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_posts p JOIN users u ON u.id=p.author_id WHERE p.id=$2 AND `+VisiblePostSQL+`)`, viewer, n).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok {
		return httpapi.NotFound("Работа не найдена")
	}
	return nil
}
func (s *Service) React(ctx context.Context, viewer, n int64, kind string, enabled bool) error {
	if kind != "like" && kind != "save" {
		return httpapi.BadRequest("invalid_action", "Неизвестное действие")
	}
	if err := s.visiblePost(ctx, viewer, n); err != nil {
		return err
	}
	table := "art_likes"
	if kind == "save" {
		table = "art_saves"
	}
	if enabled {
		_, err := s.pool.Exec(ctx, `INSERT INTO `+table+`(post_id,user_id)VALUES($1,$2)ON CONFLICT DO NOTHING`, n, viewer)
		return err
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM `+table+` WHERE post_id=$1 AND user_id=$2`, n, viewer)
	return err
}
func (s *Service) DeletePost(ctx context.Context, owner, n int64) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		var locked int64
		if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, owner).Scan(&locked); err != nil {
			return err
		}
		result, err := tx.Exec(ctx, `DELETE FROM art_posts WHERE id=$1 AND author_id=$2`, n, owner)
		if err != nil {
			return err
		}
		if result.RowsAffected() == 0 {
			return httpapi.NotFound("Работа не найдена")
		}
		var raw []byte
		if err = tx.QueryRow(ctx, `SELECT settings FROM art_profiles WHERE user_id=$1`, owner).Scan(&raw); err != nil {
			return err
		}
		p := defaults()
		if err = json.Unmarshal(raw, &p); err != nil {
			return err
		}
		value := strconv.FormatInt(n, 10)
		if p.Pinned == value {
			p.Pinned = ""
		}
		for i := range p.Sections {
			if p.Sections[i].Cover == value {
				p.Sections[i].Cover = ""
			}
		}
		raw, err = json.Marshal(p)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE art_profiles SET settings=$2,updated_at=now() WHERE user_id=$1`, owner, raw)
		return err
	})
}
func (s *Service) UpdatePost(ctx context.Context, owner, n int64, section *string, nsfw *bool) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		if section != nil && *section != "" {
			var valid bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_profiles a,jsonb_array_elements(a.settings->'sections') c WHERE a.user_id=$1 AND c->>'id'=$2)`, owner, section).Scan(&valid); err != nil {
				return err
			}
			if !valid {
				return httpapi.BadRequest("invalid_section", "Раздел не найден")
			}
		}
		result, err := tx.Exec(ctx, `UPDATE art_posts SET section=coalesce($3,section),nsfw=coalesce($4,nsfw) WHERE id=$1 AND author_id=$2`, n, owner, section, nsfw)
		if err != nil {
			return err
		}
		if result.RowsAffected() == 0 {
			return httpapi.NotFound("Работа не найдена")
		}
		return nil
	})
}

type Comment struct {
	ID         int64         `json:"id,string"`
	Author     Person        `json:"author"`
	Body       string        `json:"body"`
	CreatedAt  time.Time     `json:"created_at"`
	ReplyTo    *CommentQuote `json:"reply_to"`
	ParentID   int64         `json:"reply_to_id,string,omitempty"`
	ReplyCount *int64        `json:"reply_count,omitempty"`
	Attachment *Picture      `json:"attachment,omitempty"`
}

type CommentQuote struct {
	ID     int64  `json:"id,string"`
	Author Person `json:"author"`
	Body   string `json:"body"`
}

func (s *Service) Comments(ctx context.Context, viewer, n, before int64) ([]Comment, error) {
	return s.comments(ctx, viewer, n, before, nil)
}

func (s *Service) comments(ctx context.Context, viewer, n, before int64, thread *int64) ([]Comment, error) {
	return s.commentPage(ctx, viewer, n, before, thread, "")
}

func (s *Service) commentPage(ctx context.Context, viewer, n, cursor int64, thread *int64, view string) ([]Comment, error) {
	cte, order, root := "", "c.id DESC", ""
	page := `WHERE c.post_id=p.id AND ($3::bigint=0 OR c.id<$3)
	 AND ($4::bigint IS NULL OR c.reply_to=$4 OR ($4=0 AND NOT EXISTS (
	   SELECT 1 FROM readable_comments r WHERE r.id=c.reply_to
	 ))) ORDER BY c.id DESC LIMIT 31`
	if view == "focus" {
		cte = `, ancestors(id, parent) AS (
		  SELECT id, reply_to FROM readable_comments WHERE id=$4
		  UNION ALL
		  SELECT c.id, c.reply_to FROM ancestors a
		  JOIN readable_comments c ON c.id=a.parent AND c.id<a.id
		)`
		page = `JOIN ancestors a ON a.id=c.id WHERE c.post_id=p.id AND $3::bigint=0`
		order = "c.id"
	} else if view == "branch" {
		cte = `, descendants(id) AS (
		  SELECT id FROM readable_comments WHERE reply_to=$4 AND id>$4
		  UNION ALL
		  SELECT c.id FROM descendants d JOIN readable_comments c ON c.reply_to=d.id AND c.id>d.id
		)`
		page = `JOIN descendants d ON d.id=c.id WHERE c.post_id=p.id AND c.id>$3 ORDER BY c.id LIMIT 31`
		order = "c.id"
		root = `AND NOT EXISTS (SELECT 1 FROM readable_comments r JOIN readable_comments up ON up.id=r.reply_to WHERE r.id=$4)`
	}
	rows, err := s.pool.Query(ctx, `WITH RECURSIVE readable_comments AS NOT MATERIALIZED (
   SELECT c.*, coalesce(nullif(a.settings->>'name',''),u.public_name) AS name, coalesce(a.settings->>'avatar','') AS avatar
   FROM art_comments c JOIN users u ON u.id=c.author_id LEFT JOIN art_profiles a ON a.user_id=u.id
   WHERE c.post_id=$2 AND `+VisibleCommentSQL+`
 )`+cte+`
 SELECT coalesce(c.id,0),coalesce(c.author_id,0),coalesce(c.name,''),coalesce(c.avatar,''),coalesce(c.body,''),coalesce(c.created_at,'epoch'::timestamptz),
        coalesce(q.id,0),coalesce(q.author_id,0),coalesce(q.name,''),coalesce(q.avatar,''),coalesce(q.body,''),
        CASE WHEN $4::bigint IS NOT NULL THEN (SELECT count(*) FROM readable_comments r WHERE r.reply_to=c.id) END,
        coalesce(m.comment_id,0), coalesce(m.width,0), coalesce(m.height,0)
 FROM art_posts p JOIN users u ON u.id=p.author_id
 LEFT JOIN LATERAL (
   SELECT c.* FROM readable_comments c
   `+page+`
 ) c ON true
 LEFT JOIN LATERAL (SELECT r.* FROM readable_comments r WHERE r.id=c.reply_to LIMIT 1) q ON true
 LEFT JOIN art_comment_media m ON m.comment_id=c.id
 WHERE p.id=$2 AND `+VisiblePostSQL+`
   AND (coalesce($4::bigint,0)=0 OR EXISTS (SELECT 1 FROM readable_comments r WHERE r.id=$4)) `+root+`
 ORDER BY `+order, viewer, n, cursor, thread)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Comment{}
	found := false
	for rows.Next() {
		found = true
		var c Comment
		var quote CommentQuote
		var picture Picture
		if err = rows.Scan(&c.ID, &c.Author.ID, &c.Author.Name, &c.Author.Avatar, &c.Body, &c.CreatedAt,
			&quote.ID, &quote.Author.ID, &quote.Author.Name, &quote.Author.Avatar, &quote.Body, &c.ReplyCount,
			&picture.ID, &picture.Width, &picture.Height); err != nil {
			return nil, err
		}
		if c.ID == 0 {
			continue
		}
		if view != "" {
			c.ParentID = quote.ID
		} else if quote.ID != 0 {
			c.ReplyTo = &quote
		}
		if picture.ID != 0 {
			c.Attachment = &picture
		}
		items = append(items, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if !found {
		return nil, httpapi.NotFound("Обсуждение не найдено")
	}
	return items, nil
}
func (s *Service) Comment(ctx context.Context, viewer, n int64, body string, replyTo int64) error {
	_, err := s.createComment(ctx, viewer, n, artCommentInput{body: body, replyTo: replyTo})
	return err
}

type artCommentInput struct {
	body       string
	replyTo    int64
	requestKey string
	image      []byte
}

func (s *Service) createComment(ctx context.Context, viewer, n int64, input artCommentInput) (int64, error) {
	body := strings.TrimSpace(input.body)
	if (body == "" && len(input.image) == 0) || !textOK(body, 1000) {
		return 0, httpapi.BadRequest("invalid_comment", "Добавьте фото или текст до 1000 символов")
	}
	var file preparedCommentMedia
	if len(input.image) > 0 {
		var err error
		file, err = prepareCommentMedia(input.image)
		if err != nil {
			return 0, err
		}
	}
	var comment int64
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, viewer); err != nil {
			return err
		}
		var target int64
		// Lock the post before its comments, matching the cascade on deletion.
		if err := tx.QueryRow(ctx, `SELECT p.id FROM art_posts p JOIN users u ON u.id=p.author_id
 WHERE p.id=$2 AND `+VisiblePostSQL+` FOR SHARE OF p`, viewer, n).Scan(&target); err != nil {
			return notFound(err, "Работа не найдена")
		}
		if input.requestKey != "" {
			var hidden bool
			err := tx.QueryRow(ctx, `SELECT id, hidden_at IS NOT NULL FROM art_comments WHERE post_id=$1 AND author_id=$2 AND request_key=$3`,
				n, viewer, input.requestKey).Scan(&comment, &hidden)
			if hidden {
				return httpapi.NotFound("Комментарий не найден")
			}
			if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}
		var recipient int64
		if input.replyTo != 0 {
			if err := tx.QueryRow(ctx, `SELECT c.author_id FROM art_comments c JOIN users u ON u.id=c.author_id
 WHERE c.id=$2 AND c.post_id=$3 AND `+VisibleCommentSQL+` FOR SHARE OF c`, viewer, input.replyTo, n).Scan(&recipient); err != nil {
				return notFound(err, "Комментарий не найден")
			}
		}
		if err := tx.QueryRow(ctx, `INSERT INTO art_comments(post_id,author_id,body,reply_to,request_key)
			VALUES($1,$2,$3,nullif($4::bigint,0),nullif($5,'')) RETURNING id`, n, viewer, body, input.replyTo, input.requestKey).Scan(&comment); err != nil {
			return err
		}
		if len(file.Data) > 0 {
			if err := s.storeCommentMedia(ctx, tx, viewer, comment, file); err != nil {
				return err
			}
		}
		if recipient == viewer {
			return nil
		}
		return activity.Record(ctx, tx, s.delivery, recipient, activity.ArtReply, comment, n)
	})
	return comment, err
}
func (s *Service) DeleteComment(ctx context.Context, viewer, n int64) error {
	result, err := s.pool.Exec(ctx, `DELETE FROM art_comments c USING art_posts p WHERE c.id=$1 AND p.id=c.post_id AND (c.author_id=$2 OR p.author_id=$2)`, n, viewer)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return httpapi.NotFound("Комментарий не найден")
	}
	return nil
}
func (s *Service) Tags(ctx context.Context, viewer int64, q string) ([]string, error) {
	if !textOK(q, 32) {
		return nil, httpapi.BadRequest("invalid_query", "Тег до 32 символов")
	}
	rows, err := s.pool.Query(ctx, `SELECT t.tag FROM art_posts p JOIN users u ON u.id=p.author_id CROSS JOIN LATERAL unnest(p.tags)t(tag)
 WHERE `+VisiblePostSQL+` AND starts_with(t.tag,lower($2)) GROUP BY t.tag ORDER BY count(*) DESC,t.tag LIMIT 15`, viewer, strings.TrimPrefix(strings.TrimSpace(q), "#"))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []string{}
	for rows.Next() {
		var tag string
		if err = rows.Scan(&tag); err != nil {
			return nil, err
		}
		result = append(result, tag)
	}
	return result, rows.Err()
}
func optionalID(value string) (int64, error) {
	if value == "" {
		return 0, nil
	}
	return id(value)
}
func cursor[T any](items []T, limit int, getID func(T) int64) ([]T, string) {
	if len(items) <= limit {
		return items, ""
	}
	items = items[:limit]
	return items, strconv.FormatInt(getID(items[len(items)-1]), 10)
}
func notFound(err error, message string) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return httpapi.NotFound(message)
	}
	return err
}
