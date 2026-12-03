package social

import (
	"bytes"
	"context"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

// Attachment limits. A feed image is a phone photo, not a gallery scan.
const (
	maxAttachmentBytes = 20 << 20
	maxGifBytes        = 8 << 20
	maxGifPixels       = 40_000_000
	maxImageSide       = 4096
	// userQuotaBytes bounds one account's total attachments.
	userQuotaBytes = 100 << 20
)

// Attachment is the metadata a card needs. The bytes are fetched separately, so
// a feed page never carries image data in its JSON.
type Attachment struct {
	ID     int64
	Kind   string
	Mime   string
	Width  int
	Height int
	Size   int64
}

type preparedAttachment struct {
	Attachment
	content []byte
}

func prepareAttachment(content []byte) (preparedAttachment, error) {
	if len(content) == 0 || len(content) > maxAttachmentBytes {
		return preparedAttachment{}, httpapi.Validation(map[string]string{"file": "Файл до 20 МиБ"}, "Проверьте файл")
	}
	mime, kind, width, height, err := sniffImage(content)
	if err != nil {
		return preparedAttachment{}, err
	}
	if kind == "gif" && len(content) > maxGifBytes {
		return preparedAttachment{}, httpapi.Validation(map[string]string{"file": "GIF до 8 МиБ"}, "Проверьте файл")
	}
	if width > maxImageSide || height > maxImageSide {
		return preparedAttachment{}, httpapi.Validation(map[string]string{"file": "Слишком большое изображение"}, "Проверьте файл")
	}
	if width*height > maxGifPixels && kind == "gif" {
		return preparedAttachment{}, httpapi.Validation(map[string]string{"file": "Слишком большой GIF"}, "Проверьте файл")
	}

	// A still photo is downscaled and re-encoded once, here, before it is sealed:
	// the original is never stored, and the re-encode also drops EXIF and GPS.
	// A GIF keeps its bytes, because re-encoding would kill the animation.
	if kind == "image" {
		normalized, normalizeErr := media.NormalizeFeed(content)
		if normalizeErr != nil {
			return preparedAttachment{}, httpapi.Validation(map[string]string{"file": "Не удалось обработать изображение"}, "Проверьте файл")
		}
		content = normalized.Data
		mime = normalized.Mime
		width = normalized.Width
		height = normalized.Height
	}
	return preparedAttachment{Attachment: Attachment{Kind: kind, Mime: mime, Width: width, Height: height, Size: int64(len(content))}, content: content}, nil
}

// AddAttachment stores one file for an existing post or comment.
func (s *Service) AddAttachment(ctx context.Context, uploaderID, postID, commentID int64, content []byte) (Attachment, error) {
	file, err := prepareAttachment(content)
	if err != nil {
		return Attachment{}, err
	}
	var saved Attachment
	err = s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := lockAttachmentQuota(ctx, tx, uploaderID); err != nil {
			return err
		}
		var author int64
		if postID != 0 {
			if err := tx.QueryRow(ctx,
				`SELECT p.author_id FROM social_posts p WHERE p.id = $2 AND `+visiblePostSQL+` FOR SHARE OF p`, uploaderID, postID,
			).Scan(&author); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return httpapi.NotFound("Публикация не найдена")
				}
				return err
			}
		} else {
			if err := tx.QueryRow(ctx,
				`SELECT c.author_id FROM social_posts p JOIN social_comments c ON c.post_id = p.id
				 WHERE c.id = $2 AND `+visiblePostSQL+` AND `+visibleCommentSQL+` FOR SHARE OF p, c`, uploaderID, commentID,
			).Scan(&author); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return httpapi.NotFound("Комментарий не найден")
				}
				return err
			}
		}
		if author != uploaderID {
			return httpapi.Forbidden("Вложение добавляет автор")
		}

		var err error
		saved, err = s.storeAttachment(ctx, tx, uploaderID, postID, commentID, file)
		return err
	})
	if err != nil {
		return Attachment{}, err
	}
	return saved, err
}

func lockAttachmentQuota(ctx context.Context, tx pgx.Tx, uploaderID int64) error {
	// Both upload paths take this lock before taking a post or comment lock.
	var account int64
	return tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE`, uploaderID).Scan(&account)
}

func (s *Service) storeAttachment(ctx context.Context, tx pgx.Tx, uploaderID, postID, commentID int64, file preparedAttachment) (Attachment, error) {
	var used int64
	if err := tx.QueryRow(ctx,
		`SELECT coalesce(sum(size_bytes), 0) FROM social_attachments WHERE uploader_id = $1`, uploaderID,
	).Scan(&used); err != nil {
		return Attachment{}, err
	}
	if used+file.Size > userQuotaBytes {
		return Attachment{}, httpapi.Conflict("quota_exceeded", "Закончилось место для вложений: до 100 МиБ на человека")
	}
	saved := file.Attachment
	if err := tx.QueryRow(ctx,
		`INSERT INTO social_attachments (post_id, comment_id, uploader_id, kind, mime, width, height, size_bytes, content_sealed, key_id)
		 VALUES (nullif($1::bigint,0), nullif($2::bigint,0), $3, $4, $5, $6, $7, $8, ''::bytea, 'pending') RETURNING id`,
		postID, commentID, uploaderID, file.Kind, file.Mime, file.Width, file.Height, file.Size,
	).Scan(&saved.ID); err != nil {
		if isUniqueViolation(err) {
			return Attachment{}, httpapi.Conflict("attachment_exists", "Вложение уже добавлено")
		}
		return Attachment{}, err
	}
	sealed, err := s.content.Seal(file.content, attachmentAAD(saved.ID, uploaderID))
	if err != nil {
		return Attachment{}, err
	}
	_, err = tx.Exec(ctx, `UPDATE social_attachments SET content_sealed=$2,key_id=$3 WHERE id=$1`, saved.ID, sealed.Ciphertext, sealed.KeyID)
	return saved, err
}

const readableAttachmentSQL = `
 FROM social_attachments a
 LEFT JOIN social_comments c ON c.id = a.comment_id
 JOIN social_posts p ON p.id = coalesce(a.post_id, c.post_id)
 WHERE a.id = $2 AND ` + visiblePostSQL + `
   AND (a.comment_id IS NULL OR (` + visibleCommentSQL + `))`

func (s *Service) checkAttachmentAccess(ctx context.Context, viewerID, attachmentID int64) error {
	var id int64
	err := s.pool.QueryRow(ctx, `SELECT a.id`+readableAttachmentSQL, viewerID, attachmentID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpapi.NotFound("Вложение не найдено")
	}
	return err
}

// OpenAttachment selects ciphertext only after checking its post or comment.
func (s *Service) OpenAttachment(ctx context.Context, viewerID, attachmentID int64) (Attachment, []byte, error) {
	var attachment Attachment
	var sealed []byte
	var keyID string
	var uploaderID int64
	err := s.pool.QueryRow(ctx,
		`SELECT a.id, a.uploader_id, a.kind, a.mime, a.width, a.height, a.size_bytes, a.content_sealed, a.key_id`+
			readableAttachmentSQL, viewerID, attachmentID,
	).Scan(&attachment.ID, &uploaderID, &attachment.Kind, &attachment.Mime,
		&attachment.Width, &attachment.Height, &attachment.Size, &sealed, &keyID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Attachment{}, nil, httpapi.NotFound("Вложение не найдено")
	}
	if err != nil {
		return Attachment{}, nil, err
	}

	content, err := s.content.Open(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, attachmentAAD(attachment.ID, uploaderID))
	if err != nil {
		return Attachment{}, nil, err
	}
	return attachment, content, nil
}

// attachmentsFor loads the attachments of a page of posts in one query, so a
// feed card never triggers its own request.
func (s *Service) attachmentsFor(ctx context.Context, postIDs []int64) (map[int64]Attachment, error) {
	if len(postIDs) == 0 {
		return map[int64]Attachment{}, nil
	}
	rows, err := s.pool.Query(ctx,
		`SELECT id, post_id, kind, mime, width, height, size_bytes
		   FROM social_attachments WHERE post_id = ANY($1)`, postIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[int64]Attachment, len(postIDs))
	for rows.Next() {
		var attachment Attachment
		var postID int64
		if err := rows.Scan(&attachment.ID, &postID, &attachment.Kind, &attachment.Mime,
			&attachment.Width, &attachment.Height, &attachment.Size); err != nil {
			return nil, err
		}
		out[postID] = attachment
	}
	return out, rows.Err()
}

// sniffImage decides the real format from the bytes.
func sniffImage(content []byte) (mime, kind string, width, height int, err error) {
	config, format, decodeErr := image.DecodeConfig(bytes.NewReader(content))
	if decodeErr != nil {
		return "", "", 0, 0, httpapi.Validation(map[string]string{"file": "Поддерживаются JPEG, PNG, WebP и GIF"}, "Проверьте файл")
	}
	switch format {
	case "jpeg":
		return "image/jpeg", "image", config.Width, config.Height, nil
	case "png":
		return "image/png", "image", config.Width, config.Height, nil
	case "gif":
		return "image/gif", "gif", config.Width, config.Height, nil
	case "webp":
		return "image/webp", "image", config.Width, config.Height, nil
	}
	return "", "", 0, 0, httpapi.Validation(map[string]string{"file": "Поддерживаются JPEG, PNG, WebP и GIF"}, "Проверьте файл")
}

func attachmentAAD(attachmentID, uploaderID int64) string {
	return "social_attachment:" + strconv.FormatInt(attachmentID, 10) + ":uploader:" + strconv.FormatInt(uploaderID, 10)
}

func isUniqueViolation(err error) bool {
	type pgError interface{ SQLState() string }
	var state interface{ SQLState() string }
	if errors.As(err, &state) {
		return state.SQLState() == "23505"
	}
	return false
}

// readAttachmentBody reads a bounded raw body.
func readAttachmentBody(r *http.Request) ([]byte, error) {
	content, err := io.ReadAll(io.LimitReader(r.Body, maxAttachmentBytes+1))
	if err != nil {
		return nil, httpapi.Validation(map[string]string{"file": "Не удалось прочитать файл"}, "Проверьте файл")
	}
	if len(content) == 0 {
		return nil, httpapi.Validation(map[string]string{"file": "Выберите файл"}, "Проверьте файл")
	}
	return content, nil
}
