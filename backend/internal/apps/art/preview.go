package art

import (
	"bytes"
	"context"
	"errors"
	"image"
	"net/http"

	"github.com/HugoSmits86/nativewebp"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
	"golang.org/x/image/draw"
)

const (
	webpMime     = "image/webp"
	previewEdge  = 720
	previewLimit = 256 << 10
	avatarEdge   = 224
	avatarLimit  = 48 << 10
)

type thumbnailSize struct {
	name  string
	edges []int
	limit int
}

var (
	artPreview = thumbnailSize{"preview", []int{previewEdge, 480, 320, 240, 160}, previewLimit}
	artAvatar  = thumbnailSize{"avatar", []int{avatarEdge, 160, 128, 96}, avatarLimit}

	// shortcut: one legacy encode at a time; move old rows off the request path if contention persists after warm-up.
	legacyPreview = make(chan struct{}, 1)
)

func makeThumbnail(raw []byte, width, height int, size thumbnailSize) ([]byte, error) {
	if max(width, height) <= size.edges[0] && len(raw) <= size.limit {
		return nil, nil
	}
	source, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	for _, edge := range size.edges {
		long := max(width, height, edge)
		frame := image.NewNRGBA(image.Rect(0, 0, max(1, width*edge/long), max(1, height*edge/long)))
		draw.CatmullRom.Scale(frame, frame.Bounds(), source, source.Bounds(), draw.Src, nil)
		var out bytes.Buffer
		if err := nativewebp.Encode(&out, frame, &nativewebp.Options{CompressionLevel: nativewebp.BestSpeed}); err != nil {
			return nil, err
		}
		if out.Len() <= size.limit {
			return out.Bytes(), nil
		}
	}
	return nil, errors.New("SruArt thumbnail exceeds its byte budget")
}

func (s *Service) OpenPreview(ctx context.Context, viewer, id int64) ([]byte, string, error) {
	return s.openThumbnail(ctx, viewer, id, artPreview)
}

func (s *Service) OpenAvatar(ctx context.Context, viewer, id int64) ([]byte, string, error) {
	return s.openThumbnail(ctx, viewer, id, artAvatar)
}

type storedThumbnail struct {
	owner         int64
	width, height int
	previousBytes int
	data          []byte
	mime          string
}

func (s *Service) lookupThumbnail(ctx context.Context, viewer, id int64, size thumbnailSize) (storedThumbnail, error) {
	columns := `CASE WHEN m.preview_mime <> 'image/jpeg' THEN m.preview_sealed END AS thumb,
		m.preview_key_id AS thumb_key, m.preview_mime AS thumb_mime, m.preview_bytes AS old_bytes`
	access := mediaAccessSQL
	if size.name == "avatar" {
		columns = `m.avatar_sealed AS thumb, m.avatar_key_id AS thumb_key, 'image/webp' AS thumb_mime, m.avatar_bytes AS old_bytes`
		access += ` AND m.post_id IS NULL AND (m.owner_id=$1 OR EXISTS(
			SELECT 1 FROM art_profiles a WHERE a.user_id=m.owner_id AND m.id::text=a.settings->>'avatar'))`
	}
	var image storedThumbnail
	var sealed secure.Sealed
	var derived bool
	err := s.pool.QueryRow(ctx, `SELECT owner_id,width,height,old_bytes,thumb IS NOT NULL,
		CASE WHEN thumb IS NOT NULL THEN thumb WHEN compact THEN content_sealed END,
		CASE WHEN thumb IS NOT NULL THEN thumb_key ELSE key_id END,
		CASE WHEN thumb IS NOT NULL THEN thumb_mime ELSE mime END
		FROM (SELECT m.owner_id,m.width,m.height,m.content_sealed,m.key_id,m.mime,
		greatest(m.width,m.height)<=$3 AND m.size_bytes<=$4 AS compact,`+columns+access+`) media`,
		viewer, id, size.edges[0], size.limit).Scan(&image.owner, &image.width, &image.height,
		&image.previousBytes, &derived, &sealed.Ciphertext, &sealed.KeyID, &image.mime)
	if errors.Is(err, pgx.ErrNoRows) {
		return image, httpapi.NotFound("Изображение не найдено")
	}
	if err != nil || len(sealed.Ciphertext) == 0 {
		return image, err
	}
	aad := mediaAAD(id, image.owner)
	if derived {
		aad += ":" + size.name
	}
	image.data, err = s.content.Open(sealed, aad)
	return image, err
}

func (s *Service) openThumbnail(ctx context.Context, viewer, id int64, size thumbnailSize) ([]byte, string, error) {
	image, err := s.lookupThumbnail(ctx, viewer, id, size)
	if err != nil || image.data != nil {
		return image.data, image.mime, err
	}
	select {
	case legacyPreview <- struct{}{}:
		defer func() { <-legacyPreview }()
	default:
		return nil, "", &httpapi.Error{Status: http.StatusTooManyRequests, Code: "preview_busy", Message: "Предпросмотр готовится"}
	}
	// Another request may have filled the cache between the lookup and acquiring the slot.
	image, err = s.lookupThumbnail(ctx, viewer, id, size)
	if err != nil || image.data != nil {
		return image.data, image.mime, err
	}
	original, _, err := s.OpenMedia(ctx, viewer, id)
	if err != nil {
		return nil, "", err
	}
	thumbnail, err := makeThumbnail(original, image.width, image.height, size)
	if err != nil {
		return nil, "", err
	}
	sealed, err := s.content.Seal(thumbnail, mediaAAD(id, image.owner)+":"+size.name)
	if err != nil {
		return nil, "", err
	}
	err = s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if extra := len(thumbnail) - image.previousBytes; extra > 0 {
			// Serialize quota increases with uploads, without deleting drafts during a read.
			var owner int64
			if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, image.owner).Scan(&owner); err != nil {
				return err
			}
			fits, err := hasMediaSpace(ctx, tx, owner, extra)
			if err != nil || !fits {
				return err
			}
		}
		if size.name == "avatar" {
			_, err := tx.Exec(ctx, `UPDATE art_media SET avatar_sealed=$2,avatar_key_id=$3,avatar_bytes=$4
				WHERE id=$1 AND avatar_sealed IS NULL`, id, sealed.Ciphertext, sealed.KeyID, len(thumbnail))
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE art_media SET preview_sealed=$2,preview_key_id=$3,preview_bytes=$4,preview_mime=$5
			WHERE id=$1 AND (preview_sealed IS NULL OR preview_mime='image/jpeg')`, id, sealed.Ciphertext, sealed.KeyID, len(thumbnail), webpMime)
		return err
	})
	return thumbnail, webpMime, err
}
