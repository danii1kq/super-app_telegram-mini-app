package art

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

func TestContestFileFormats(t *testing.T) {
	pdf := []byte("%PDF-1.7\nTest")
	if mime, err := contestFileType("Задание.pdf", pdf); err != nil || mime != "application/pdf" {
		t.Fatal(mime, err)
	}
	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	for _, name := range []string{"[Content_Types].xml", "word/document.xml"} {
		file, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = file.Write([]byte("<test/>")); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if mime, err := contestFileType("task.docx", archive.Bytes()); err != nil || mime != "application/vnd.openxmlformats-officedocument.wordprocessingml.document" {
		t.Fatal(mime, err)
	}
	for _, input := range []struct {
		name string
		raw  []byte
	}{
		{"test.svg", []byte("<svg onload=alert(1)>x</svg>")},
		{"test.pdf", []byte("<script>alert(1)</script>")},
		{"test.png", pdf}, {"test.zip", pdf}, {"test.txt", []byte{0, 255}}, {"test.txt", nil},
	} {
		if _, err := contestFileType(input.name, input.raw); err == nil {
			t.Fatalf("accepted invalid %s", input.name)
		}
	}
}

func TestContestTaskFilePrivacyAndLimits(t *testing.T) {
	s, mux := fixture(t)
	ctx := context.Background()
	file, err := s.UploadContestFile(ctx, 1, 0, "../../Задание.txt", []byte("Draw a moon garden"))
	if err != nil || file.Name != "Задание.txt" {
		t.Fatal(file, err)
	}
	get := func(viewer int) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", fmt.Sprintf("/api/v1/art/contest-files/%d", file.ID), nil)
		if viewer != 0 {
			req.Header.Set("Authorization", fmt.Sprintf("Bearer art-%d", viewer))
		}
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		return response
	}
	if get(0).Code != 401 || get(2).Code != 404 {
		t.Fatal("draft file exposed")
	}
	input := NewContest{Title: "Moon", Task: "Draw a garden", EndsAt: time.Now().Add(time.Hour), Files: []string{fmt.Sprint(file.ID)}}
	if _, err = s.CreateContest(ctx, 2, input); err == nil {
		t.Fatal("foreign draft attached")
	}
	var count int
	if err = s.pool.QueryRow(ctx, `SELECT count(*) FROM art_contests`).Scan(&count); err != nil || count != 0 {
		t.Fatal("failed attachment left a contest", count, err)
	}
	contest, err := s.CreateContest(ctx, 1, input)
	if err != nil {
		t.Fatal(err)
	}
	response := get(2)
	if response.Code != 200 || response.Body.String() != "Draw a moon garden" || response.Header().Get("Content-Disposition") == "" || response.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal(response.Code, response.Body.String(), response.Header())
	}
	contests, err := s.Contests(ctx, 2, contest, 0)
	if err != nil || len(contests) != 1 || len(contests[0].Files) != 1 || contests[0].Files[0].ID != file.ID {
		t.Fatal(contests, err)
	}
	if s.DeleteContestFile(ctx, 2, file.ID) == nil {
		t.Fatal("participant removed task file")
	}
	if _, err = s.UploadContestFile(ctx, 2, contest, "other.txt", []byte("test")); err == nil {
		t.Fatal("participant edited task files")
	}
	if _, err = s.CreateContest(ctx, 1, input); err == nil {
		t.Fatal("file attached to two contests")
	}

	for i := 0; i < 4; i++ {
		req := httptest.NewRequest("POST", fmt.Sprintf("/api/v1/art/contests/%d/files?name=%s", contest, url.QueryEscape(fmt.Sprintf("Файл%d.txt", i))), bytes.NewBufferString("test"))
		req.Header.Set("Authorization", "Bearer art-1")
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		if response.Code != 200 {
			t.Fatal(response.Code, response.Body.String())
		}
	}
	if _, err = s.UploadContestFile(ctx, 1, contest, "six.txt", []byte("test")); err == nil {
		t.Fatal("six files allowed")
	}
	if _, err = s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id,blocked_id)VALUES(2,1)`); err != nil {
		t.Fatal(err)
	}
	if get(2).Code != 404 {
		t.Fatal("block bypassed in task download")
	}
	if err = s.DeleteContestFile(ctx, 1, file.ID); err != nil {
		t.Fatal(err)
	}
	if get(1).Code != 404 {
		t.Fatal("removed file still readable")
	}

	image := picture(t, s, 1)
	if _, err = s.pool.Exec(ctx, `UPDATE art_media SET size_bytes=$2 WHERE id=$1`, image.ID, quota); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UploadContestFile(ctx, 1, 0, "over-quota.txt", []byte("test")); err == nil {
		t.Fatal("task upload bypassed shared quota")
	}
	if _, err = s.pool.Exec(ctx, `UPDATE art_contests SET ends_at=now()-interval '1 second' WHERE id=$1`, contest); err != nil {
		t.Fatal(err)
	}
	if _, err = s.UploadContestFile(ctx, 1, contest, "late.txt", []byte("test")); err == nil {
		t.Fatal("closed task edited")
	}
}
