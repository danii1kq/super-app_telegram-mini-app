package user

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"net/http"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"golang.org/x/image/draw"
)

var avatarPreviewSlot = make(chan struct{}, 1)

func (s *Service) avatarPreview(ctx context.Context, id int64, fetchedAt time.Time, content []byte) ([]byte, string, error) {
	select {
	case avatarPreviewSlot <- struct{}{}:
		defer func() { <-avatarPreviewSlot }()
	default:
		return nil, "", &httpapi.Error{Status: http.StatusTooManyRequests, Code: "avatar_busy", Message: "Фото обрабатывается"}
	}
	preview, err := encodeAvatarPreview(content)
	if err != nil {
		return nil, "", err
	}
	sealed, err := s.content.Seal(preview, avatarAAD(id)+":preview")
	if err != nil {
		return nil, "", err
	}
	_, err = s.pool.Exec(ctx, `UPDATE user_avatars SET preview_sealed=$2, preview_key_id=$3
	 WHERE user_id=$1 AND fetched_at=$4 AND preview_sealed IS NULL AND octet_length(content_sealed)>0`, id, sealed.Ciphertext, sealed.KeyID, fetchedAt)
	return preview, "image/jpeg", err
}

func encodeAvatarPreview(raw []byte) ([]byte, error) {
	const edge = 144
	config, err := jpeg.DecodeConfig(bytes.NewReader(raw))
	if err != nil || config.Width <= 0 || config.Height <= 0 || int64(config.Width)*int64(config.Height) > 12_000_000 {
		return nil, httpapi.NotFound("Фото недоступно")
	}
	if max(config.Width, config.Height) <= edge && len(raw) <= 24<<10 {
		return raw, nil
	}
	img, err := jpeg.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, httpapi.NotFound("Фото недоступно")
	}
	long := max(edge, config.Width, config.Height)
	frame := image.NewRGBA(image.Rect(0, 0, max(1, config.Width*edge/long), max(1, config.Height*edge/long)))
	draw.ApproxBiLinear.Scale(frame, frame.Bounds(), img, img.Bounds(), draw.Src, nil)
	var out bytes.Buffer
	err = jpeg.Encode(&out, frame, &jpeg.Options{Quality: 84})
	return out.Bytes(), err
}
