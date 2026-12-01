package work

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/apps/art"
	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

func TestTaskPortfolioChecksOwnershipAndCurrentArtAccess(t *testing.T) {
	s, ctx := workTestService(t)
	for _, name := range []string{"000002_social_chat", "000042_roles_and_moderation", "000046_art", "000051_art_nsfw", "000052_art_moderation_previews_rules"} {
		migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", name+".up.sql"))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := s.pool.Exec(ctx, string(migration)); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	s.SetPortfolioVisibility(art.NewService(s.pool, s.content).WorkPortfolioVisible)
	if _, err := s.pool.Exec(ctx, `ALTER TABLE users ADD COLUMN sruzen_access boolean NOT NULL DEFAULT false`); err != nil {
		t.Fatal(err)
	}

	people := workUsers(t, s, ctx, "artist", "client", "newcomer")
	tokenFor := func(index int, artVersion int) string {
		t.Helper()
		id := people[index]
		token := "session-" + strconv.Itoa(index)
		if _, err := s.pool.Exec(ctx, `INSERT INTO sessions(token_hash,user_id,expires_at)
		 VALUES($1,$2,now()+interval '1 hour')`, secure.TokenHash(token), id); err != nil {
			t.Fatal(err)
		}
		if _, err := s.pool.Exec(ctx, `INSERT INTO user_settings(user_id,srunal_rules_version,art_rules_version)
		 VALUES($1,$2,$3)`, id, auth.SRUNALRulesVersion, artVersion); err != nil {
			t.Fatal(err)
		}
		return token
	}
	ownerToken, viewerToken, noArtRules := tokenFor(0, auth.ArtRulesVersion), tokenFor(1, auth.ArtRulesVersion), tokenFor(2, 0)
	if _, err := s.pool.Exec(ctx, `INSERT INTO art_posts(author_id,title,hidden_at,nsfw)
	 VALUES ($1,'Available',NULL,false),($2,'Other owner',NULL,false),($1,'Hidden',now(),false),($1,'Hidden by filter',NULL,true)`,
		people[0], people[1]); err != nil {
		t.Fatal(err)
	}

	sessions := auth.NewService(s.pool, nil, s.content, time.Hour)
	sessions.EnforceRules()
	mux := http.NewServeMux()
	NewHandler(s, sessions).Register(mux)
	request := func(method, path, token, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		if response.Code != status {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, response.Code, status, response.Body)
		}
		return response
	}
	create := func(token, kind, ref string, status int) taskDTO {
		t.Helper()
		body := `{"title":"Illustration work","body":"I make illustrations","category":"drawing","kind":"` + kind + `","portfolio":` + ref + `}`
		response := request(http.MethodPost, "/api/v1/work/tasks", token, body, status)
		var task taskDTO
		if status == http.StatusCreated {
			if err := json.Unmarshal(response.Body.Bytes(), &task); err != nil {
				t.Fatal(err)
			}
		}
		return task
	}
	read := func(token, id string) taskDTO {
		t.Helper()
		response := request(http.MethodGet, "/api/v1/work/tasks/"+id, token, "", http.StatusOK)
		var task taskDTO
		if err := json.Unmarshal(response.Body.Bytes(), &task); err != nil {
			t.Fatal(err)
		}
		return task
	}

	const available = `{"kind":"post","post_id":"1"}`
	detail := create(ownerToken, KindOffer, available, http.StatusCreated)
	gallery := create(ownerToken, KindOffer, `{"kind":"gallery"}`, http.StatusCreated)
	if view := read(viewerToken, detail.ID); view.Portfolio == nil || view.Portfolio.PostID != "1" {
		t.Fatalf("portfolio missing from listing detail: %+v", view.Portfolio)
	}
	if view := read(viewerToken, gallery.ID); view.Portfolio == nil || view.Portfolio.Kind != "gallery" || view.Portfolio.PostID != "" {
		t.Fatalf("gallery missing from listing detail: %+v", view.Portfolio)
	}
	if view := read(noArtRules, detail.ID); view.Portfolio != nil {
		t.Fatal("viewer without Art rules received a portfolio")
	}
	if board := request(http.MethodGet, "/api/v1/work/tasks?kind=offer&limit=20", viewerToken, "", http.StatusOK); strings.Contains(board.Body.String(), `"portfolio"`) {
		t.Fatal("portfolio was included in the board")
	}
	for _, id := range []string{"2", "3", "4", "01", "0", "9223372036854775808"} {
		create(ownerToken, KindOffer, `{"kind":"post","post_id":"`+id+`"}`, http.StatusBadRequest)
	}
	create(ownerToken, KindHelp, available, http.StatusBadRequest)
	create(noArtRules, KindOffer, `{"kind":"gallery"}`, http.StatusForbidden)

	if _, err := s.pool.Exec(ctx, `UPDATE art_posts SET hidden_at=now() WHERE id=1`); err != nil {
		t.Fatal(err)
	}
	if view := read(viewerToken, detail.ID); view.Portfolio != nil {
		t.Fatal("hidden artwork remained linked")
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks(blocker_id,blocked_id) VALUES($1,$2)`, people[0], people[1]); err != nil {
		t.Fatal(err)
	}
	if view := read(viewerToken, gallery.ID); view.Portfolio != nil {
		t.Fatal("blocked viewer received a gallery")
	}
	if _, err := s.pool.Exec(ctx, `DELETE FROM art_posts WHERE id=1`); err != nil {
		t.Fatal(err)
	}
	if view := read(ownerToken, detail.ID); view.Portfolio != nil {
		t.Fatal("deleted artwork remained linked")
	}
}
