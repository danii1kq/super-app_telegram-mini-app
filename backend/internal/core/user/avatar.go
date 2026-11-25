package user

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

// AvatarTTL is how long a cached photo is trusted. Telegram changes a photo
// rarely, and a profile read must not call the Bot API every time.
const AvatarTTL = 6 * time.Hour

// maxAvatarBytes bounds one download. A profile photo is a thumbnail, not a
// gallery image.
const maxAvatarBytes = 2 << 20

// PhotoSource is the Bot API surface the avatar cache needs.
type PhotoSource interface {
	ProfilePhoto(ctx context.Context, userID int64) (*telegram.PhotoSize, error)
	DownloadFile(ctx context.Context, fileID string, limit int64) ([]byte, error)
}

// SetPhotoSource gives the service the Bot API client. Without it avatars are
// simply absent, which the UI already handles with initials.
func (s *Service) SetPhotoSource(source PhotoSource) { s.photos = source }

// Avatar returns a cached photo for an account, refreshing it when stale.
//
// The Telegram id is opened with the identity key, the fetch happens on the
// server, and the bytes are stored sealed: the browser never sees a Bot API URL,
// because that URL carries the bot token.
func (s *Service) Avatar(ctx context.Context, viewerID, userID int64, preview bool) ([]byte, string, error) {
	if s.photos == nil {
		return nil, "", httpapi.NotFound("Фото недоступно")
	}
	// The viewer must be able to see the account at all.
	var active bool
	if err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM users u WHERE u.id = $2 AND u.status = 'active'
		   AND NOT EXISTS (SELECT 1 FROM social_blocks b
		                    WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
		                       OR (b.blocker_id = u.id AND b.blocked_id = $1)))`,
		viewerID, userID,
	).Scan(&active); err != nil {
		return nil, "", err
	}
	if !active {
		return nil, "", httpapi.NotFound("Фото недоступно")
	}

	// A fresh row is served as is.
	var sealed []byte
	var keyID, mime string
	var fetchedAt time.Time
	var failedAt *time.Time
	var ready bool
	err := s.pool.QueryRow(ctx,
		`SELECT CASE WHEN $2 THEN coalesce(preview_sealed,content_sealed) ELSE content_sealed END,
		 CASE WHEN $2 THEN coalesce(preview_key_id,key_id) ELSE key_id END,
		 mime, fetched_at, failed_at, $2 AND preview_sealed IS NOT NULL FROM user_avatars WHERE user_id=$1`, userID, preview,
	).Scan(&sealed, &keyID, &mime, &fetchedAt, &failedAt, &ready)
	serve := func() ([]byte, string, error) {
		if len(sealed) == 0 {
			return nil, "", httpapi.NotFound("Фото недоступно")
		}
		aad := avatarAAD(userID)
		if ready {
			aad += ":preview"
		}
		content, err := s.content.Open(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, aad)
		if err != nil {
			return nil, "", err
		}
		if preview && !ready {
			return s.avatarPreview(ctx, userID, fetchedAt, content)
		}
		if ready {
			mime = "image/jpeg"
		}
		return content, mime, nil
	}
	if err == nil && time.Since(fetchedAt) < AvatarTTL {
		return serve()
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, "", err
	}
	// A recent failure is not retried on every read.
	if failedAt != nil && time.Since(*failedAt) < AvatarTTL {
		return serve()
	}

	content, updated, fetchErr := s.fetchAvatar(ctx, userID)
	if fetchErr != nil {
		if errors.Is(fetchErr, errNoAvatar) {
			return nil, "", httpapi.NotFound("Фото недоступно")
		}
		// Remember the failure but keep serving the old photo when there is one.
		_, _ = s.pool.Exec(ctx, `UPDATE user_avatars SET failed_at = now() WHERE user_id = $1`, userID)
		if err == nil && len(sealed) > 0 {
			return serve()
		}
		return nil, "", httpapi.NotFound("Фото недоступно")
	}
	if preview {
		return s.avatarPreview(ctx, userID, updated, content)
	}
	return content, "image/jpeg", nil
}

var errNoAvatar = errors.New("no avatar")

// fetchAvatar downloads the current photo and stores it.
func (s *Service) fetchAvatar(ctx context.Context, userID int64) ([]byte, time.Time, error) {
	var fetchedAt time.Time
	var telegramSealed []byte
	var keyID string
	if err := s.pool.QueryRow(ctx,
		`SELECT telegram_id_sealed, key_id FROM users WHERE id = $1 AND status = 'active'`, userID,
	).Scan(&telegramSealed, &keyID); err != nil {
		return nil, fetchedAt, err
	}
	raw, err := s.identity.Open(secure.Sealed{KeyID: keyID, Ciphertext: telegramSealed}, "user:telegram_id")
	if err != nil {
		return nil, fetchedAt, err
	}
	var telegramID int64
	if _, err := fmt.Sscan(string(raw), &telegramID); err != nil {
		return nil, fetchedAt, err
	}

	photo, err := s.photos.ProfilePhoto(ctx, telegramID)
	if err != nil {
		return nil, fetchedAt, err
	}
	if photo == nil {
		// No photo: the UI shows initials, and the miss is cached.
		_, _ = s.pool.Exec(ctx,
			`INSERT INTO user_avatars (user_id, file_unique_id, content_sealed, key_id, mime, failed_at)
			 VALUES ($1, '', ''::bytea, 'none', 'image/jpeg', now())
			 ON CONFLICT (user_id) DO UPDATE SET failed_at=now(), content_sealed=''::bytea, preview_sealed=NULL, preview_key_id=NULL`,
			userID)
		return nil, fetchedAt, errNoAvatar
	}

	content, err := s.photos.DownloadFile(ctx, photo.FileID, maxAvatarBytes)
	if err != nil {
		return nil, fetchedAt, err
	}
	sealed, err := s.content.Seal(content, avatarAAD(userID))
	if err != nil {
		return nil, fetchedAt, err
	}
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO user_avatars (user_id, file_unique_id, content_sealed, key_id, mime, fetched_at, failed_at)
		 VALUES ($1, $2, $3, $4, 'image/jpeg', now(), NULL)
		 ON CONFLICT (user_id) DO UPDATE
		   SET file_unique_id = excluded.file_unique_id, content_sealed = excluded.content_sealed,
		       key_id = excluded.key_id, mime = excluded.mime, fetched_at = now(), failed_at = NULL,
		       preview_sealed=NULL, preview_key_id=NULL
		 RETURNING fetched_at`,
		userID, photo.FileUniqueID, sealed.Ciphertext, sealed.KeyID,
	).Scan(&fetchedAt); err != nil {
		return nil, fetchedAt, err
	}
	return content, fetchedAt, nil
}

func avatarAAD(userID int64) string {
	return "user_avatar:" + strconv.FormatInt(userID, 10)
}
