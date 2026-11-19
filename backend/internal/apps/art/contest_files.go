package art

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"io"
	"mime"
	"net/http"
	"path"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

const maxContestFiles = 5
const maxContestFileTotal = 25 << 20

type ContestFile struct {
	ID   int64  `json:"id,string"`
	Name string `json:"name"`
	Mime string `json:"mime"`
	Size int    `json:"size"`
}

func contestFileType(name string, raw []byte) (string, error) {
	invalid := httpapi.BadRequest("invalid_file", "Выберите JPEG, PNG, WebP, PDF, DOCX, TXT, PSD или ZIP до 10 МБ")
	if len(raw) == 0 || len(raw) > maxUpload {
		return "", invalid
	}
	extension := strings.ToLower(path.Ext(name))
	switch extension {
	case ".png", ".jpg", ".jpeg", ".webp":
		cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
		formats := map[string]string{".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp"}
		if err != nil || format != formats[extension] || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 16_000_000 {
			return "", invalid
		}
		if format == "jpeg" {
			return "image/jpeg", nil
		}
		return "image/" + format, nil
	case ".pdf":
		if bytes.HasPrefix(raw, []byte("%PDF-")) {
			return "application/pdf", nil
		}
	case ".txt":
		if utf8.Valid(raw) && !bytes.ContainsRune(raw, 0) {
			return "text/plain; charset=utf-8", nil
		}
	case ".psd":
		if len(raw) >= 26 && bytes.Equal(raw[:6], []byte{'8', 'B', 'P', 'S', 0, 1}) {
			return "image/vnd.adobe.photoshop", nil
		}
	case ".zip", ".docx":
		archive, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
		if err != nil || len(archive.File) > 2000 {
			return "", invalid
		}
		if extension == ".zip" {
			return "application/zip", nil
		}
		contentTypes, document := false, false
		for _, file := range archive.File {
			contentTypes = contentTypes || file.Name == "[Content_Types].xml"
			document = document || file.Name == "word/document.xml"
		}
		if contentTypes && document {
			return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", nil
		}
	}
	return "", invalid
}

func fileAAD(file, owner int64) string {
	return fmt.Sprintf("art_contest_file:%d:owner:%d", file, owner)
}

func lockContestFiles(ctx context.Context, tx pgx.Tx, owner, contest int64) error {
	var author int64
	if err := tx.QueryRow(ctx, `SELECT author_id FROM art_contests WHERE id=$1 FOR UPDATE`, contest).Scan(&author); err != nil {
		return notFound(err, "Конкурс не найден")
	}
	if author != owner {
		return httpapi.Forbidden("Файлы задания добавляет организатор")
	}
	var closed bool
	if err := tx.QueryRow(ctx, `SELECT ends_at<=clock_timestamp() FROM art_contests WHERE id=$1`, contest).Scan(&closed); err != nil {
		return err
	}
	if closed {
		return httpapi.Conflict("contest_ended", "Конкурс завершён")
	}
	return nil
}

func (s *Service) UploadContestFile(ctx context.Context, owner, contest int64, name string, raw []byte) (ContestFile, error) {
	name = path.Base(strings.ReplaceAll(strings.TrimSpace(name), "\\", "/"))
	if name == "" || name == "." || !textOK(name, 200) || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return ContestFile{}, httpapi.BadRequest("invalid_filename", "Проверьте имя файла")
	}
	contentType, err := contestFileType(name, raw)
	if err != nil {
		return ContestFile{}, err
	}
	file := ContestFile{Name: name, Mime: contentType, Size: len(raw)}
	err = s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		if contest != 0 {
			if err := lockContestFiles(ctx, tx, owner, contest); err != nil {
				return err
			}
			var count, total int
			if err := tx.QueryRow(ctx, `SELECT count(*),coalesce(sum(size_bytes),0) FROM art_contest_files WHERE contest_id=$1`, contest).Scan(&count, &total); err != nil {
				return err
			}
			if count >= maxContestFiles || total+file.Size > maxContestFileTotal {
				return httpapi.Conflict("files_limit", "До 5 файлов, суммарно до 25 МБ")
			}
		}
		if err := checkUploadQuota(ctx, tx, owner, file.Size); err != nil {
			return err
		}
		var contestID *int64
		if contest != 0 {
			contestID = &contest
		}
		if err := tx.QueryRow(ctx, `INSERT INTO art_contest_files(owner_id,contest_id,name,mime,size_bytes,content_sealed,key_id)VALUES($1,$2,$3,$4,$5,''::bytea,'pending')RETURNING id`, owner, contestID, file.Name, file.Mime, file.Size).Scan(&file.ID); err != nil {
			return err
		}
		sealed, err := s.content.Seal(raw, fileAAD(file.ID, owner))
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE art_contest_files SET content_sealed=$2,key_id=$3 WHERE id=$1`, file.ID, sealed.Ciphertext, sealed.KeyID)
		return err
	})
	return file, err
}

func (s *Service) OpenContestFile(ctx context.Context, viewer, n int64) (ContestFile, []byte, error) {
	var file ContestFile
	var owner int64
	var raw []byte
	var key string
	err := s.pool.QueryRow(ctx, `SELECT f.id,f.owner_id,f.name,f.mime,f.size_bytes,f.content_sealed,f.key_id
 FROM art_contest_files f JOIN users u ON u.id=f.owner_id
 WHERE f.id=$2 AND `+visibleUser+` AND (f.contest_id IS NOT NULL OR f.owner_id=$1)`, viewer, n).Scan(&file.ID, &owner, &file.Name, &file.Mime, &file.Size, &raw, &key)
	if errors.Is(err, pgx.ErrNoRows) {
		return file, nil, httpapi.NotFound("Файл не найден")
	}
	if err != nil {
		return file, nil, err
	}
	raw, err = s.content.Open(secure.Sealed{KeyID: key, Ciphertext: raw}, fileAAD(file.ID, owner))
	return file, raw, err
}

func (s *Service) DeleteContestFile(ctx context.Context, owner, n int64) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		var contest *int64
		if err := tx.QueryRow(ctx, `SELECT contest_id FROM art_contest_files WHERE id=$1 AND owner_id=$2`, n, owner).Scan(&contest); err != nil {
			return notFound(err, "Файл не найден")
		}
		if contest != nil {
			if err := lockContestFiles(ctx, tx, owner, *contest); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `DELETE FROM art_contest_files WHERE id=$1 AND owner_id=$2`, n, owner)
		if err != nil || contest == nil {
			return err
		}
		return checkEventReference(ctx, tx, *contest)
	})
}

func checkEventReference(ctx context.Context, tx pgx.Tx, event int64) error {
	var missing bool
	err := tx.QueryRow(ctx, `SELECT kind='dtiys' AND NOT EXISTS(
 SELECT 1 FROM art_contest_files WHERE contest_id=$1 AND mime IN ('image/png','image/jpeg','image/webp')
 ) FROM art_contests WHERE id=$1`, event).Scan(&missing)
	if err != nil {
		return err
	}
	if missing {
		return httpapi.BadRequest("reference_required", "Для DTIYS нужен референс JPEG, PNG или WebP")
	}
	return nil
}

func (s *Service) attachContestFiles(ctx context.Context, tx pgx.Tx, owner, contest int64, files []string) error {
	if len(files) > maxContestFiles {
		return httpapi.BadRequest("files_limit", "До 5 файлов задания")
	}
	total := 0
	seen := map[int64]bool{}
	for _, value := range files {
		n, err := id(value)
		if err != nil {
			return err
		}
		if seen[n] {
			return httpapi.BadRequest("invalid_file", "Файлы не должны повторяться")
		}
		seen[n] = true
		var size int
		if err = tx.QueryRow(ctx, `UPDATE art_contest_files SET contest_id=$3 WHERE id=$1 AND owner_id=$2 AND contest_id IS NULL RETURNING size_bytes`, n, owner, contest).Scan(&size); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return httpapi.BadRequest("invalid_file", "Выберите свои незанятые файлы задания")
			}
			return err
		}
		total += size
	}
	if total > maxContestFileTotal {
		return httpapi.BadRequest("files_limit", "Суммарный размер файлов до 25 МБ")
	}
	return nil
}

func (h *Handler) uploadContestFile(w http.ResponseWriter, r *http.Request) {
	release, ok := media.TryAcquireUpload()
	if !ok {
		w.Header().Set("Retry-After", "5")
		httpapi.WriteError(w, &httpapi.Error{Status: 429, Code: "upload_busy", Message: "Повторите загрузку через несколько секунд"})
		return
	}
	defer release()
	contest, err := optionalID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxUpload+1))
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_file", "Не удалось прочитать файл"))
		return
	}
	user, _ := auth.UserFrom(r.Context())
	file, err := h.service.UploadContestFile(r.Context(), user.ID, contest, r.URL.Query().Get("name"), raw)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, 200, file)
}
func (h *Handler) contestFile(w http.ResponseWriter, r *http.Request) {
	n, err := pathID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	user, _ := auth.UserFrom(r.Context())
	file, raw, err := h.service.OpenContestFile(r.Context(), user.ID, n)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", file.Mime)
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": file.Name}))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "sandbox")
	_, _ = w.Write(raw)
}
func (h *Handler) deleteContestFile(w http.ResponseWriter, r *http.Request, viewer int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, h.service.DeleteContestFile(r.Context(), viewer, n)
}
