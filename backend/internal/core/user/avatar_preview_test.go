package user

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/telegram"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAvatarPreviewFitsEdgeAndPreservesOriginal(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 432, 288))
	for y := range 288 {
		for x := range 432 {
			img.SetRGBA(x, y, color.RGBA{R: uint8(x), G: uint8(y), B: uint8(x * y), A: 255})
		}
	}
	var original bytes.Buffer
	if err := jpeg.Encode(&original, img, &jpeg.Options{Quality: 94}); err != nil {
		t.Fatal(err)
	}
	preview, err := encodeAvatarPreview(original.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	config, err := jpeg.DecodeConfig(bytes.NewReader(preview))
	if err != nil || config.Width != 144 || config.Height != 96 || len(preview) >= original.Len() {
		t.Fatalf("preview: %+v %d vs %d bytes (%v)", config, len(preview), original.Len(), err)
	}
	if _, err := encodeAvatarPreview([]byte("not a JPEG")); err == nil {
		t.Fatal("accepted invalid image")
	}
}

type unavailablePhotoSource struct{}

func (unavailablePhotoSource) ProfilePhoto(context.Context, int64) (*telegram.PhotoSize, error) {
	return nil, errors.New("cached photo should avoid the Bot API")
}

func (unavailablePhotoSource) DownloadFile(context.Context, string, int64) ([]byte, error) {
	return nil, errors.New("cached photo should avoid the Bot API")
}

func TestAvatarPreviewCacheAndVisibility(t *testing.T) {
	dsn := os.Getenv("SRUNAL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SRUNAL_TEST_DATABASE_URL for isolated PostgreSQL integration tests")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	admin, err := pgxpool.NewWithConfig(ctx, cfg.Copy())
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := "avatar_test_" + strconv.FormatInt(time.Now().UnixNano(), 36)
	if _, err := admin.Exec(ctx, `CREATE SCHEMA `+schema); err != nil {
		t.Fatal(err)
	}
	defer admin.Exec(ctx, `DROP SCHEMA `+schema+` CASCADE`)
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	for _, file := range []string{"000001_core_identity.up.sql", "000002_social_chat.up.sql", "000036_avatars.up.sql", "000066_avatar_previews.up.sql"} {
		query, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", file))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(query)); err != nil {
			t.Fatal(err)
		}
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	service := NewService(&postgres.Pool{Pool: pool})
	service.content, service.photos = cipher, unavailablePhotoSource{}
	var raw bytes.Buffer
	if err := jpeg.Encode(&raw, image.NewRGBA(image.Rect(0, 0, 600, 600)), nil); err != nil {
		t.Fatal(err)
	}
	sealed, err := cipher.Seal(raw.Bytes(), avatarAAD(1))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO users (telegram_id_lookup, telegram_id_sealed, key_id, public_name)
	 VALUES ('owner', ''::bytea, 'test', 'Owner'), ('viewer', ''::bytea, 'test', 'Viewer')`); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO user_avatars (user_id, file_unique_id, content_sealed, key_id, mime)
	 VALUES (1, 'avatar', $1, $2, 'image/jpeg')`, sealed.Ciphertext, sealed.KeyID); err != nil {
		t.Fatal(err)
	}
	preview, _, err := service.Avatar(ctx, 2, 1, true)
	if err != nil || len(preview) == 0 || len(preview) >= raw.Len() {
		t.Fatalf("failed to generate preview: %v", err)
	}
	cached, _, err := service.Avatar(ctx, 2, 1, true)
	if err != nil || !bytes.Equal(preview, cached) {
		t.Fatalf("failed to reuse encrypted preview: %v", err)
	}
	full, _, err := service.Avatar(ctx, 2, 1, false)
	if err != nil || !bytes.Equal(full, raw.Bytes()) {
		t.Fatalf("original changed: %v", err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO social_blocks (blocker_id,blocked_id) VALUES (1,2)`); err != nil {
		t.Fatal(err)
	}
	_, _, err = service.Avatar(ctx, 2, 1, true)
	var apiError *httpapi.Error
	if !errors.As(err, &apiError) || apiError.Status != 404 {
		t.Fatalf("blocked viewer got avatar: %v", err)
	}
}
