package social

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

type Comment struct {
	ID         int64
	PostID     int64
	AuthorID   int64
	AuthorName string
	Body       string
	CreatedAt  time.Time
	ReplyTo    *CommentQuote
	ParentID   *int64
	Attachment *Attachment
	ReplyCount *int64
}

type CommentQuote struct {
	ID         int64
	AuthorName string
	Body       string
}

type NewComment struct {
	Body       string
	ReplyToID  int64
	requestKey string
	image      []byte
}

// The quote uses the same visibility as the comment it references.
const visibleCommentSQL = `c.deleted_at IS NULL AND c.hidden_at IS NULL
 AND EXISTS (SELECT 1 FROM users author WHERE author.id = c.author_id AND author.status = 'active')
 AND NOT EXISTS (SELECT 1 FROM user_restrictions r
   WHERE r.user_id = c.author_id AND r.kind = 'ban' AND r.revoked_at IS NULL
     AND (r.expires_at IS NULL OR r.expires_at > now()))
 AND NOT EXISTS (SELECT 1 FROM social_blocks b
   WHERE (b.blocker_id = c.author_id AND b.blocked_id = $1)
      OR (b.blocker_id = $1 AND b.blocked_id = c.author_id))`

// VisibleCommentSQL also checks moderation report targets.
const VisibleCommentSQL = visibleCommentSQL

// Comments returns the next page, newest first after checking post access.
func (s *Service) Comments(ctx context.Context, viewerID, postID, beforeID int64) ([]Comment, error) {
	return s.comments(ctx, viewerID, postID, beforeID, nil)
}

func (s *Service) comments(ctx context.Context, viewerID, postID, beforeID int64, thread *int64) ([]Comment, error) {
	return s.commentPage(ctx, viewerID, postID, beforeID, thread, "")
}

func (s *Service) commentPage(ctx context.Context, viewerID, postID, cursor int64, thread *int64, view string) ([]Comment, error) {
	cte, order, root := "", "c.id DESC", ""
	page := `WHERE c.post_id=p.id AND ($3::bigint=0 OR c.id<$3)
	    AND ($4::bigint IS NULL OR c.reply_to_id=$4 OR ($4=0 AND NOT EXISTS (
	      SELECT 1 FROM readable_comments r WHERE r.id=c.reply_to_id
	    ))) ORDER BY c.id DESC LIMIT 21`
	if view == "focus" {
		cte = `, ancestors(id, parent) AS (
		  SELECT id, reply_to_id FROM readable_comments WHERE id=$4
		  UNION ALL
		  SELECT c.id, c.reply_to_id FROM ancestors a
		  JOIN readable_comments c ON c.id=a.parent AND c.id<a.id
		)`
		page = `JOIN ancestors a ON a.id=c.id WHERE c.post_id=p.id AND $3::bigint=0`
		order = "c.id"
	} else if view == "branch" {
		cte = `, descendants(id) AS (
		    SELECT id FROM readable_comments WHERE reply_to_id=$4 AND id>$4
		    UNION ALL
		    SELECT c.id FROM descendants d JOIN readable_comments c ON c.reply_to_id=d.id AND c.id>d.id
		  )`
		page = `JOIN descendants d ON d.id=c.id WHERE c.post_id=p.id AND c.id>$3 ORDER BY c.id LIMIT 31`
		order = "c.id"
		root = `AND NOT EXISTS (SELECT 1 FROM readable_comments r JOIN readable_comments up ON up.id=r.reply_to_id WHERE r.id=$4)`
	}
	rows, err := s.pool.Query(ctx, `WITH RECURSIVE readable_comments AS NOT MATERIALIZED (
	  SELECT c.* FROM social_comments c WHERE c.post_id = $2 AND `+visibleCommentSQL+`
	 )`+cte+`
	 SELECT coalesce(c.id, 0), coalesce(c.author_id, 0), coalesce(u.public_name, ''),
	  coalesce(c.body_public, ''), c.body_sealed, c.key_id, coalesce(c.created_at, 'epoch'::timestamptz),
	  parent.id, coalesce(parent.author_id, 0), coalesce(parent_user.public_name, ''),
	  coalesce(parent.body_public, ''), parent.body_sealed, parent.key_id,
	  coalesce(a.id, 0), coalesce(a.kind, ''), coalesce(a.mime, ''),
	  coalesce(a.width, 0), coalesce(a.height, 0), coalesce(a.size_bytes, 0),
	  CASE WHEN $4::bigint IS NOT NULL THEN (SELECT count(*) FROM readable_comments r WHERE r.reply_to_id=c.id) END
	 FROM social_posts p
	 LEFT JOIN LATERAL (
	   SELECT c.* FROM readable_comments c
	   `+page+`
	 ) c ON true
	 LEFT JOIN users u ON u.id = c.author_id
	 LEFT JOIN LATERAL (
	   SELECT r.id, r.author_id, r.body_public, r.body_sealed, r.key_id
	   FROM readable_comments r WHERE r.id = c.reply_to_id LIMIT 1
	 ) parent ON true
	 LEFT JOIN users parent_user ON parent_user.id = parent.author_id
	 LEFT JOIN social_attachments a ON a.comment_id = c.id
	 WHERE p.id = $2 AND `+visiblePostSQL+`
	   AND (coalesce($4::bigint, 0) = 0 OR EXISTS (SELECT 1 FROM readable_comments r WHERE r.id = $4)) `+root+`
	 ORDER BY `+order, viewerID, postID, cursor, thread)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Comment, 0, 21)
	found := false
	for rows.Next() {
		found = true
		comment := Comment{PostID: postID}
		var attachment Attachment
		var text, parent commentText
		var parentID *int64
		var parentAuthorID int64
		var parentName string
		if err := rows.Scan(&comment.ID, &comment.AuthorID, &comment.AuthorName, &text.public, &text.sealed, &text.keyID, &comment.CreatedAt,
			&parentID, &parentAuthorID, &parentName, &parent.public, &parent.sealed, &parent.keyID,
			&attachment.ID, &attachment.Kind, &attachment.Mime, &attachment.Width, &attachment.Height, &attachment.Size,
			&comment.ReplyCount); err != nil {
			return nil, err
		}
		if comment.ID == 0 {
			continue
		}
		if attachment.ID != 0 {
			comment.Attachment = &attachment
		}
		comment.Body, err = s.openComment(comment.ID, comment.AuthorID, text)
		if err != nil {
			return nil, err
		}
		if view != "" {
			comment.ParentID = parentID
		} else if parentID != nil {
			comment.ReplyTo, err = s.quoteComment(*parentID, parentAuthorID, parentName, parent)
			if err != nil {
				return nil, err
			}
		}
		out = append(out, comment)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if !found {
		return nil, httpapi.NotFound("Обсуждение не найдено")
	}
	return out, nil
}

func (s *Service) CreateComment(ctx context.Context, authorID, postID int64, input NewComment) (Comment, error) {
	body := strings.TrimSpace(input.Body)
	if (body == "" && len(input.image) == 0) || len([]rune(body)) > 2000 {
		return Comment{}, httpapi.Validation(map[string]string{"body": "Введите комментарий до 2000 символов"}, "Проверьте текст")
	}
	// A mute blocks writing but not reading. Checked after validation so a bad
	// request is rejected the same way with or without a database.
	if s.pool != nil {
		var muted bool
		if err := s.pool.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM user_restrictions
			                 WHERE user_id=$1 AND kind='mute' AND revoked_at IS NULL
			                   AND (expires_at IS NULL OR expires_at > now()))`, authorID).Scan(&muted); err != nil {
			return Comment{}, err
		}
		if muted {
			return Comment{}, httpapi.Forbidden("Вам запрещено писать")
		}
	}
	var file preparedAttachment
	if len(input.image) != 0 {
		var err error
		file, err = prepareAttachment(input.image)
		if err != nil {
			return Comment{}, err
		}
	}
	comment := Comment{PostID: postID, AuthorID: authorID, Body: body}
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if file.Size > 0 {
			if err := lockAttachmentQuota(ctx, tx, authorID); err != nil {
				return err
			}
		}
		var audience string
		var postAuthorID int64
		if err := tx.QueryRow(ctx, `SELECT p.audience,p.author_id FROM social_posts p
		 WHERE `+visiblePostSQL+` AND p.id = $2 FOR UPDATE OF p`, authorID, postID).Scan(&audience, &postAuthorID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return httpapi.NotFound("Публикация не найдена")
			}
			return err
		}
		if input.requestKey != "" {
			existing, err := s.commentByRequest(ctx, tx, authorID, postID, input.requestKey)
			if !errors.Is(err, pgx.ErrNoRows) {
				comment = existing
				return err
			}
		}
		var parentAuthorID int64
		if input.ReplyToID != 0 {
			var parent commentText
			var parentName string
			err := tx.QueryRow(ctx, `SELECT c.author_id, u.public_name, coalesce(c.body_public, ''), c.body_sealed, c.key_id
			 FROM social_comments c JOIN users u ON u.id = c.author_id
			 WHERE c.post_id = $2 AND c.id = $3 AND `+visibleCommentSQL+` FOR SHARE OF c`,
				authorID, postID, input.ReplyToID).Scan(&parentAuthorID, &parentName, &parent.public, &parent.sealed, &parent.keyID)
			if errors.Is(err, pgx.ErrNoRows) {
				return httpapi.NotFound("Комментарий не найден")
			}
			if err != nil {
				return err
			}
			comment.ReplyTo, err = s.quoteComment(input.ReplyToID, parentAuthorID, parentName, parent)
			if err != nil {
				return err
			}
		}
		if err := tx.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('social_comments', 'id'))`).Scan(&comment.ID); err != nil {
			return err
		}
		var public *string
		var sealed []byte
		var keyID *string
		if audience == "public" {
			public = &body
		} else {
			value, err := s.content.SealString(body, CommentTextAAD(comment.ID, authorID))
			if err != nil {
				return err
			}
			sealed, keyID = value.Ciphertext, &value.KeyID
		}
		if err := tx.QueryRow(ctx, `INSERT INTO social_comments (id, post_id, author_id, body_public, body_sealed, key_id, reply_to_id, request_key)
		 OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5, $6, nullif($7::bigint, 0), nullif($8,'')) RETURNING created_at`,
			comment.ID, postID, authorID, public, sealed, keyID, input.ReplyToID, input.requestKey).Scan(&comment.CreatedAt); err != nil {
			return err
		}
		if file.Size > 0 {
			attachment, err := s.storeAttachment(ctx, tx, authorID, 0, comment.ID, file)
			if err != nil {
				return err
			}
			comment.Attachment = &attachment
		}
		recipient := parentAuthorID
		if input.ReplyToID == 0 {
			recipient = postAuthorID
		}
		if recipient != authorID {
			if err := activity.Record(ctx, tx, s.delivery, recipient, activity.FeedReply, comment.ID, postID); err != nil {
				return err
			}
		}
		return tx.QueryRow(ctx, `SELECT public_name FROM users WHERE id = $1`, authorID).Scan(&comment.AuthorName)
	})
	return comment, err
}

func (s *Service) DeleteComment(ctx context.Context, authorID, commentID int64) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE social_comments
		 SET deleted_at = now(), body_public = NULL, body_sealed = NULL, key_id = NULL
		 WHERE id = $1 AND author_id = $2 AND deleted_at IS NULL`, commentID, authorID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return httpapi.NotFound("Комментарий не найден")
		}
		_, err = tx.Exec(ctx, `DELETE FROM social_attachments WHERE comment_id = $1`, commentID)
		return err
	})
}

func (s *Service) commentByRequest(ctx context.Context, tx pgx.Tx, author, post int64, key string) (Comment, error) {
	comment := Comment{PostID: post, AuthorID: author}
	var file Attachment
	var text commentText
	var allowed bool
	err := tx.QueryRow(ctx, `SELECT c.id, c.created_at, u.public_name, coalesce(c.body_public,''), c.body_sealed, c.key_id,
		(`+visibleCommentSQL+`), coalesce(a.id,0), coalesce(a.kind,''), coalesce(a.mime,''),
		coalesce(a.width,0), coalesce(a.height,0), coalesce(a.size_bytes,0)
		FROM social_comments c JOIN users u ON u.id=c.author_id LEFT JOIN social_attachments a ON a.comment_id=c.id
		WHERE c.author_id=$1 AND c.post_id=$2 AND c.request_key=$3`, author, post, key).
		Scan(&comment.ID, &comment.CreatedAt, &comment.AuthorName, &text.public, &text.sealed, &text.keyID, &allowed,
			&file.ID, &file.Kind, &file.Mime, &file.Width, &file.Height, &file.Size)
	if err != nil {
		return Comment{}, err
	}
	if !allowed {
		return Comment{}, httpapi.NotFound("Комментарий не найден")
	}
	if file.ID > 0 {
		comment.Attachment = &file
	}
	comment.Body, err = s.openComment(comment.ID, author, text)
	return comment, err
}

type commentText struct {
	public string
	sealed []byte
	keyID  *string
}

func (s *Service) openComment(id, authorID int64, text commentText) (string, error) {
	if len(text.sealed) == 0 || text.keyID == nil {
		return text.public, nil
	}
	return s.content.OpenString(secure.Sealed{KeyID: *text.keyID, Ciphertext: text.sealed}, CommentTextAAD(id, authorID))
}

func (s *Service) quoteComment(id, authorID int64, authorName string, text commentText) (*CommentQuote, error) {
	body, err := s.openComment(id, authorID, text)
	if err != nil {
		return nil, err
	}
	if characters := []rune(body); len(characters) > 160 {
		body = string(characters[:160]) + "…"
	}
	return &CommentQuote{ID: id, AuthorName: authorName, Body: body}, nil
}

// CommentTextAAD binds private comment text to its comment and author.
func CommentTextAAD(commentID, authorID int64) string {
	return "social_comment:" + itoa(commentID) + ":author:" + itoa(authorID)
}
