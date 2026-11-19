package art

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/png"
	"strconv"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
	"golang.org/x/image/draw"
)

const maxUpload = 10 << 20

// shortcut: gallery bytes stay in Postgres under this quota; move to object storage when gallery storage dominates the database.
const quota = 200 << 20

type Picture struct {
	ID       int64 `json:"id,string"`
	Width    int   `json:"width"`
	Height   int   `json:"height"`
	Position int   `json:"position"`
}

func normalize(raw []byte) (media.Result, error) {
	if len(raw) == 0 || len(raw) > maxUpload {
		return media.Result{}, httpapi.BadRequest("invalid_image", "Изображение до 10 МБ")
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 16_000_000 || cfg.Width > 8192 || cfg.Height > 8192 || (format != "jpeg" && format != "png" && format != "webp") {
		return media.Result{}, httpapi.BadRequest("invalid_image", "JPEG, PNG или WebP до 16 мегапикселей")
	}
	if format == "jpeg" {
		result, err := media.NormalizeFeed(raw)
		if err != nil {
			return result, httpapi.BadRequest("invalid_image", "Не удалось обработать изображение")
		}
		return result, nil
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return media.Result{}, httpapi.BadRequest("invalid_image", "Изображение повреждено")
	}
	w, h := cfg.Width, cfg.Height
	long := max(w, h)
	if long > 2560 {
		w = max(1, w*2560/long)
		h = max(1, h*2560/long)
		dst := image.NewNRGBA(image.Rect(0, 0, w, h))
		draw.CatmullRom.Scale(dst, dst.Bounds(), img, img.Bounds(), draw.Src, nil)
		img = dst
	}
	// Preserve line art and transparency; the shared photo encoder always emits JPEG.
	var out bytes.Buffer
	if err = png.Encode(&out, img); err != nil {
		return media.Result{}, err
	}
	if out.Len() > 12<<20 {
		return media.Result{}, httpapi.BadRequest("invalid_image", "Уменьшите размер изображения")
	}
	return media.Result{Data: out.Bytes(), Mime: "image/png", Width: w, Height: h}, nil
}
func mediaAAD(n, owner int64) string { return fmt.Sprintf("art_media:%d:owner:%d", n, owner) }

const mediaAccessSQL = ` FROM art_media m JOIN users u ON u.id=m.owner_id
 WHERE m.id=$2 AND ` + visibleUser + ` AND (m.post_id IS NULL OR EXISTS(
 SELECT 1 FROM art_posts p WHERE p.id=m.post_id AND p.hidden_at IS NULL))
 AND (m.owner_id=$1 OR m.post_id IS NOT NULL OR EXISTS(
 SELECT 1 FROM art_profiles a WHERE a.user_id=m.owner_id AND m.id::text IN (a.settings->>'avatar',a.settings->>'banner',a.settings->>'background_image')))`

func (s *Service) Upload(ctx context.Context, owner int64, raw []byte) (Picture, error) {
	normalized, err := normalize(raw)
	if err != nil {
		return Picture{}, err
	}
	preview, err := makeThumbnail(normalized.Data, normalized.Width, normalized.Height, artPreview)
	if err != nil {
		return Picture{}, err
	}
	var p Picture
	p.Width = normalized.Width
	p.Height = normalized.Height
	err = s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		if err := checkUploadQuota(ctx, tx, owner, len(normalized.Data)+len(preview)); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO art_media(owner_id,mime,width,height,size_bytes,content_sealed,key_id)VALUES($1,$2,$3,$4,$5,''::bytea,'pending') RETURNING id`, owner, normalized.Mime, p.Width, p.Height, len(normalized.Data)).Scan(&p.ID); err != nil {
			return err
		}
		sealed, err := s.content.Seal(normalized.Data, mediaAAD(p.ID, owner))
		if err != nil {
			return err
		}
		var previewSealed secure.Sealed
		var previewMime string
		if preview != nil {
			previewMime = webpMime
			previewSealed, err = s.content.Seal(preview, mediaAAD(p.ID, owner)+":preview")
			if err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `UPDATE art_media SET content_sealed=$2,key_id=$3,preview_sealed=$4,
			preview_key_id=nullif($5,''),preview_mime=nullif($6,''),preview_bytes=$7 WHERE id=$1`,
			p.ID, sealed.Ciphertext, sealed.KeyID, previewSealed.Ciphertext, previewSealed.KeyID, previewMime, len(preview))
		return err
	})
	return p, err
}
func (s *Service) OpenMedia(ctx context.Context, viewer, n int64) ([]byte, string, error) {
	var raw []byte
	var mime, key string
	var owner int64
	err := s.pool.QueryRow(ctx, `SELECT m.content_sealed,m.mime,m.key_id,m.owner_id`+mediaAccessSQL, viewer, n).Scan(&raw, &mime, &key, &owner)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "", httpapi.NotFound("Изображение не найдено")
	}
	if err != nil {
		return nil, "", err
	}
	data, err := s.content.Open(secure.Sealed{KeyID: key, Ciphertext: raw}, mediaAAD(n, owner))
	return data, mime, err
}
func (s *Service) DeleteMedia(ctx context.Context, owner, n int64) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		result, err := tx.Exec(ctx, `DELETE FROM art_media m WHERE m.id=$2 AND m.owner_id=$1 AND m.post_id IS NULL AND NOT EXISTS(
  SELECT 1 FROM art_profiles a WHERE a.user_id=$1 AND $3 IN (a.settings->>'avatar',a.settings->>'banner',a.settings->>'background_image'))`, owner, n, strconv.FormatInt(n, 10))
		if err != nil {
			return err
		}
		if result.RowsAffected() == 0 {
			return httpapi.Conflict("media_in_use", "Изображение используется или недоступно")
		}
		return nil
	})
}

func checkUploadQuota(ctx context.Context, tx pgx.Tx, owner int64, incoming int) error {
	// Abandoned drafts expire; published art and referenced profile images stay.
	if _, err := tx.Exec(ctx, `DELETE FROM art_media m WHERE m.owner_id=$1 AND m.post_id IS NULL AND m.created_at<now()-interval '1 day'
 AND NOT EXISTS(SELECT 1 FROM art_profiles a WHERE a.user_id=$1 AND m.id::text IN (a.settings->>'avatar',a.settings->>'banner',a.settings->>'background_image'))`, owner); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM art_contest_files WHERE owner_id=$1 AND contest_id IS NULL AND created_at<now()-interval '1 day'`, owner); err != nil {
		return err
	}
	fits, err := hasMediaSpace(ctx, tx, owner, incoming)
	if err != nil {
		return err
	}
	if !fits {
		return httpapi.Conflict("quota_exceeded", "Лимит файлов SruArt 200 МБ, удалите ненужные материалы")
	}
	return nil
}

func hasMediaSpace(ctx context.Context, tx pgx.Tx, owner int64, incoming int) (bool, error) {
	var used int64
	err := tx.QueryRow(ctx, `SELECT (SELECT coalesce(sum(size_bytes+preview_bytes+avatar_bytes),0) FROM art_media WHERE owner_id=$1)
		+(SELECT coalesce(sum(size_bytes),0) FROM art_contest_files WHERE owner_id=$1)
		+(SELECT coalesce(sum(size_bytes+preview_bytes),0) FROM art_comment_media WHERE owner_id=$1)`, owner).Scan(&used)
	return used+int64(incoming) <= quota, err
}
