package work

import (
	"context"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

// Attachment limits. A brief is a drawing, a PDF or an archive, not a video.
const (
	maxFileBytes  = 20 << 20
	maxFilesTask  = 3
	maxTotalBytes = 20 << 20
)

// allowedMime is the set a task may carry. Anything else is refused instead of
// being stored and served back to a browser.
var allowedMime = map[string]bool{
	"image/jpeg": true, "image/png": true, "image/webp": true,
	"application/pdf": true,
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": true,
	"application/msword": true,
	"application/zip":    true,
	"application/x-zip-compressed": true,
	"application/acad":   true,
	"application/dxf":    true,
	"image/vnd.dxf":      true,
	"application/octet-stream": true,
}

type FileMeta struct {
	ID        int64
	TaskID    int64
	Name      string
	Mime      string
	Size      int64
	Kind      string
	CreatedAt string
}

// AddFile stores one attachment for a task.
//
// A brief belongs to the author and is readable by anyone who can read the task.
// A result belongs to the chosen doer and is readable by the two parties only.
func (s *Service) AddFile(ctx context.Context, uploaderID, taskID int64, kind, name, mime string, content []byte) (FileMeta, error) {
	return s.addFile(ctx, uploaderID, taskID, kind, name, mime, content, "")
}

func (s *Service) addFile(ctx context.Context, uploaderID, taskID int64, kind, name, mime string, content []byte, key string) (FileMeta, error) {
	if kind != "brief" && kind != "result" {
		return FileMeta{}, httpapi.BadRequest("invalid_kind", "Неизвестный тип файла")
	}
	name = strings.TrimSpace(filepath.Base(name))
	if name == "" || name == "." || len([]rune(name)) > 200 {
		return FileMeta{}, httpapi.Validation(map[string]string{"file": "Некорректное имя файла"}, "Проверьте файл")
	}
	if !allowedMime[mime] {
		return FileMeta{}, httpapi.Validation(map[string]string{"file": "Этот формат не поддерживается"}, "Проверьте файл")
	}
	if len(content) == 0 || len(content) > maxFileBytes {
		return FileMeta{}, httpapi.Validation(map[string]string{"file": "Файл до 20 МиБ"}, "Проверьте файл")
	}

	file := FileMeta{TaskID: taskID, Name: name, Mime: mime, Size: int64(len(content)), Kind: kind}
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		task, err := lockTask(ctx, tx, taskID)
		if err != nil {
			return err
		}
		switch kind {
		case "brief":
			if task.authorID != uploaderID {
				return httpapi.Forbidden("Материалы задания добавляет автор")
			}
			if task.state == StateCancelled || task.state == StateCompleted {
				return httpapi.Conflict("task_closed", "Задание закрыто")
			}
		case "result":
			if task.assigneeID == nil || *task.assigneeID != uploaderID {
				return httpapi.Forbidden("Результат загружает исполнитель")
			}
			if task.state != StateAssigned && task.state != StateSubmitted {
				return httpapi.Conflict("task_state", "Задание не в работе")
			}
		}

		if key != "" {
			err := tx.QueryRow(ctx, `SELECT id, name, mime, size_bytes FROM work_files
				WHERE task_id=$1 AND uploader_id=$2 AND kind=$3 AND request_key=$4`,
				taskID, uploaderID, kind, key).Scan(&file.ID, &file.Name, &file.Mime, &file.Size)
			if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}
		var count int
		var total int64
		if err := tx.QueryRow(ctx,
			`SELECT count(*), coalesce(sum(size_bytes), 0) FROM work_files WHERE task_id = $1 AND kind = $2`,
			taskID, kind,
		).Scan(&count, &total); err != nil {
			return err
		}
		if count >= maxFilesTask {
			return httpapi.Conflict("too_many_files", "Не больше трёх файлов")
		}
		if total+int64(len(content)) > maxTotalBytes {
			return httpapi.Conflict("files_too_large", "Суммарный размер файлов больше 20 МиБ")
		}

		if err := tx.QueryRow(ctx,
			`INSERT INTO work_files (task_id, uploader_id, kind, name, mime, size_bytes, content_sealed, key_id, request_key)
			 VALUES ($1, $2, $3, $4, $5, $6, ''::bytea, 'pending', nullif($7, '')::uuid) RETURNING id`,
			taskID, uploaderID, kind, name, mime, len(content), key,
		).Scan(&file.ID); err != nil {
			return err
		}
		sealed, err := s.content.Seal(content, fileAAD(file.ID, taskID))
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx,
			`UPDATE work_files SET content_sealed = $2, key_id = $3 WHERE id = $1`,
			file.ID, sealed.Ciphertext, sealed.KeyID)
		return err
	})
	if err != nil {
		return FileMeta{}, err
	}
	return file, nil
}

// Files lists the attachments the viewer may see.
func (s *Service) Files(ctx context.Context, viewerID, taskID int64) ([]FileMeta, error) {
	task, err := s.Task(ctx, viewerID, taskID)
	if err != nil {
		return nil, err
	}
	// A result is for the two parties; a brief is for anyone who can read the task.
	kindFilter := "('brief')"
	if task.Mine || task.Assigned {
		kindFilter = "('brief', 'result')"
	}
	rows, err := s.pool.Query(ctx,
		`SELECT id, task_id, name, mime, size_bytes, kind, created_at
		   FROM work_files WHERE task_id = $1 AND kind IN `+kindFilter+` ORDER BY id`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]FileMeta, 0, 4)
	for rows.Next() {
		var file FileMeta
		var createdAt = new(string)
		if err := rows.Scan(&file.ID, &file.TaskID, &file.Name, &file.Mime, &file.Size, &file.Kind, createdAt); err != nil {
			return nil, err
		}
		file.CreatedAt = *createdAt
		out = append(out, file)
	}
	return out, rows.Err()
}

// OpenFile returns one attachment after the same permission check as the list.
func (s *Service) OpenFile(ctx context.Context, viewerID, taskID, fileID int64) (FileMeta, []byte, error) {
	task, err := s.Task(ctx, viewerID, taskID)
	if err != nil {
		return FileMeta{}, nil, err
	}
	var file FileMeta
	var sealed []byte
	var keyID string
	err = s.pool.QueryRow(ctx,
		`SELECT id, task_id, name, mime, size_bytes, kind, content_sealed, key_id
		   FROM work_files WHERE id = $1 AND task_id = $2`, fileID, taskID,
	).Scan(&file.ID, &file.TaskID, &file.Name, &file.Mime, &file.Size, &file.Kind, &sealed, &keyID)
	if errors.Is(err, pgx.ErrNoRows) {
		return FileMeta{}, nil, httpapi.NotFound("Файл не найден")
	}
	if err != nil {
		return FileMeta{}, nil, err
	}
	if file.Kind == "result" && !task.Mine && !task.Assigned {
		// Neutral answer: a stranger learns nothing about the result.
		return FileMeta{}, nil, httpapi.NotFound("Файл не найден")
	}
	content, err := s.content.Open(secure.Sealed{KeyID: keyID, Ciphertext: sealed}, fileAAD(file.ID, file.TaskID))
	if err != nil {
		return FileMeta{}, nil, err
	}
	return file, content, nil
}

// readUpload reads a bounded raw body. The name comes from the query and the
// type from the request header, so the server never parses multipart.
func readUpload(r *http.Request) (name, mime string, content []byte, err error) {
	name = strings.TrimSpace(r.URL.Query().Get("name"))
	if name == "" {
		name = "file"
	}
	content, err = io.ReadAll(io.LimitReader(r.Body, maxFileBytes+1))
	if err != nil {
		return "", "", nil, httpapi.Validation(map[string]string{"file": "Не удалось прочитать файл"}, "Проверьте файл")
	}
	if len(content) == 0 {
		return "", "", nil, httpapi.Validation(map[string]string{"file": "Выберите файл"}, "Проверьте файл")
	}
	mime = strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]))
	if mime == "" || mime == "application/octet-stream" {
		// A browser sends the type it guessed; the extension is the second opinion.
		if guessed := mimeByExtension(name); guessed != "" {
			mime = guessed
		}
	}
	return name, mime, content, nil
}

func mimeByExtension(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".pdf":
		return "application/pdf"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".docx":
		return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	case ".doc":
		return "application/msword"
	case ".zip":
		return "application/zip"
	case ".dwg":
		return "application/acad"
	case ".dxf":
		return "image/vnd.dxf"
	}
	return ""
}
