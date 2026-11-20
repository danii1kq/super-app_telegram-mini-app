package art

import (
	"context"
	"fmt"
	"net/http"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

type preparedCommentMedia struct {
	media.Result
	preview []byte
}

func prepareCommentMedia(raw []byte) (preparedCommentMedia, error) {
	image, err := normalize(raw)
	if err != nil {
		return preparedCommentMedia{}, err
	}
	preview, err := makeThumbnail(image.Data, image.Width, image.Height, artPreview)
	return preparedCommentMedia{Result: image, preview: preview}, err
}

func commentMediaAAD(comment, owner int64) string {
	return fmt.Sprintf("art_comment_media:%d:owner:%d", comment, owner)
}

func (s *Service) storeCommentMedia(ctx context.Context, tx pgx.Tx, owner, comment int64, file preparedCommentMedia) error {
	if err := checkUploadQuota(ctx, tx, owner, len(file.Data)+len(file.preview)); err != nil {
		return err
	}
	aad := commentMediaAAD(comment, owner)
	full, err := s.content.Seal(file.Data, aad)
	if err != nil {
		return err
	}
	var preview secure.Sealed
	if len(file.preview) > 0 {
		preview, err = s.content.Seal(file.preview, aad+":preview")
		if err != nil {
			return err
		}
	}
	_, err = tx.Exec(ctx, `INSERT INTO art_comment_media
		(comment_id,owner_id,mime,width,height,size_bytes,content_sealed,key_id,preview_sealed,preview_key_id,preview_bytes)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,nullif($10,''),$11)`,
		comment, owner, file.Mime, file.Width, file.Height, len(file.Data), full.Ciphertext, full.KeyID,
		preview.Ciphertext, preview.KeyID, len(file.preview))
	return err
}

func (s *Service) openCommentMedia(ctx context.Context, viewer, comment int64, full bool) ([]byte, string, error) {
	var sealed secure.Sealed
	var owner int64
	var mime string
	var preview bool
	err := s.pool.QueryRow(ctx, `SELECT m.owner_id,
		CASE WHEN `+commentPreviewSQL+` THEN m.preview_sealed ELSE m.content_sealed END,
		CASE WHEN `+commentPreviewSQL+` THEN m.preview_key_id ELSE m.key_id END,
		CASE WHEN `+commentPreviewSQL+` THEN 'image/webp' ELSE m.mime END, `+commentPreviewSQL+`
		FROM art_comment_media m JOIN art_comments c ON c.id=m.comment_id
		JOIN users u ON u.id=c.author_id
		WHERE c.id=$2 AND `+VisibleCommentSQL+` AND EXISTS (
		  SELECT 1 FROM art_posts p JOIN users u ON u.id=p.author_id WHERE p.id=c.post_id AND `+VisiblePostSQL+`
		)`, viewer, comment, full).Scan(&owner, &sealed.Ciphertext, &sealed.KeyID, &mime, &preview)
	if err != nil {
		return nil, "", notFound(err, "Изображение не найдено")
	}
	aad := commentMediaAAD(comment, owner)
	if preview {
		aad += ":preview"
	}
	data, err := s.content.Open(sealed, aad)
	return data, mime, err
}

const commentPreviewSQL = "(NOT $3::boolean AND m.preview_sealed IS NOT NULL)"

func (h *Handler) commentImage(w http.ResponseWriter, r *http.Request) {
	comment, err := pathID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	user, _ := auth.UserFrom(r.Context())
	data, mime, err := h.service.openCommentMedia(r.Context(), user.ID, comment, r.URL.Query().Get("size") == "full")
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}
