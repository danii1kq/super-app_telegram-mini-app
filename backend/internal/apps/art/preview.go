package art

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
	"golang.org/x/image/draw"
)

const previewEdge = 720
const previewLimit = 256 << 10

var legacyPreview = make(chan struct{}, 1)

func makePreview(raw []byte, width, height int) ([]byte, string, error) {
	if max(width, height) <= previewEdge && len(raw) <= previewLimit {
		return nil, "", nil
	}
	source, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, "", err
	}
	for _, edge := range []int{previewEdge, 480, 320, 240} {
		long := max(width, height, edge)
		frame := image.NewNRGBA(image.Rect(0, 0, max(1, width*edge/long), max(1, height*edge/long)))
		draw.CatmullRom.Scale(frame, frame.Bounds(), source, source.Bounds(), draw.Src, nil)
		var out bytes.Buffer
		mime := "image/png"
		if frame.Opaque() {
			mime = "image/jpeg"
			err = jpeg.Encode(&out, frame, &jpeg.Options{Quality: 80})
		} else {
			err = png.Encode(&out, frame)
		}
		if err != nil {
			return nil, "", err
		}
		if out.Len() <= previewLimit {
			return out.Bytes(), mime, nil
		}
	}
	return nil, "", errors.New("SruArt preview exceeds its byte budget")
}

func (s *Service) OpenPreview(ctx context.Context, viewer, id int64) ([]byte, string, error) {
	var raw []byte
	var key, mime string
	var owner int64
	var width, height int
	var compact bool
	err := s.pool.QueryRow(ctx, `SELECT
		CASE WHEN m.preview_sealed IS NOT NULL THEN m.preview_sealed
		     WHEN greatest(m.width,m.height)<=$3 AND m.size_bytes<=$4 THEN m.content_sealed END,
		coalesce(m.preview_key_id,m.key_id),coalesce(m.preview_mime,m.mime),m.owner_id,m.width,m.height,
		m.preview_sealed IS NULL AND greatest(m.width,m.height)<=$3 AND m.size_bytes<=$4`+
		mediaAccessSQL, viewer, id, previewEdge, previewLimit).Scan(&raw, &key, &mime, &owner, &width, &height, &compact)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "", httpapi.NotFound("Изображение не найдено")
	}
	if err != nil {
		return nil, "", err
	}
	if len(raw) != 0 {
		aad := mediaAAD(id, owner)
		if !compact {
			aad += ":preview"
		}
		data, err := s.content.Open(secure.Sealed{KeyID: key, Ciphertext: raw}, aad)
		return data, mime, err
	}
	select {
	case legacyPreview <- struct{}{}:
		defer func() { <-legacyPreview }()
	default:
		return nil, "", &httpapi.Error{Status: http.StatusTooManyRequests, Code: "preview_busy", Message: "Предпросмотр готовится"}
	}
	original, originalMime, err := s.OpenMedia(ctx, viewer, id)
	if err != nil {
		return nil, "", err
	}
	preview, mime, err := makePreview(original, width, height)
	if err != nil {
		return nil, "", err
	}
	if preview == nil {
		return original, originalMime, nil
	}
	sealed, err := s.content.Seal(preview, mediaAAD(id, owner)+":preview")
	if err != nil {
		return nil, "", err
	}
	_, err = s.pool.Exec(ctx, `UPDATE art_media SET preview_sealed=$2,preview_key_id=$3,preview_mime=$4,preview_bytes=$5
		WHERE id=$1 AND preview_sealed IS NULL`, id, sealed.Ciphertext, sealed.KeyID, mime, len(preview))
	return preview, mime, err
}
