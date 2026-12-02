package moderation

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func reportFixture(t *testing.T) (*Service, context.Context, func(string, string, string, int64) *httptest.ResponseRecorder) {
	t.Helper()
	dsn := os.Getenv("SRUNAL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SRUNAL_TEST_DATABASE_URL for isolated report tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := "report_test_" + strconv.FormatInt(time.Now().UnixNano(), 36)
	name := pgx.Identifier{schema}.Sanitize()
	if _, err = admin.Exec(ctx, `CREATE SCHEMA `+name); err != nil {
		t.Fatal(err)
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	cfg.MaxConns = 5
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		admin.Exec(context.Background(), `DROP SCHEMA `+name+` CASCADE`)
		admin.Close(context.Background())
	})
	for _, file := range []string{"000001_core_identity.up.sql", "000002_social_chat.up.sql", "000037_feed_attachments.up.sql", "000042_roles_and_moderation.up.sql", "000043_report_hardening.up.sql", "000046_art.up.sql", "000052_art_moderation_previews_rules.up.sql", "000057_art_comment_images.up.sql", "000058_art_comment_moderation.up.sql", "000059_moderation_appeals.up.sql", "000034_friends.up.sql", "000060_user_activity.up.sql"} {
		raw, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", file))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(file, err)
		}
	}
	if _, err := pool.Exec(ctx, `ALTER TABLE users ADD COLUMN sruzen_access boolean NOT NULL DEFAULT false`); err != nil {
		t.Fatal(err)
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	s := NewService(pool, cipher)
	for _, u := range []struct {
		id   int64
		role string
	}{{10, "user"}, {20, "user"}, {30, "moderator"}, {40, "admin"}, {50, "user"}} {
		if _, err = pool.Exec(ctx, `INSERT INTO users (id,telegram_id_lookup,telegram_id_sealed,key_id,public_name,role) OVERRIDING SYSTEM VALUE VALUES($1,$2,'test','test',$2,$3)`, u.id, fmt.Sprint("Person", u.id), u.role); err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, `INSERT INTO sessions (user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')`, u.id, secure.TokenHash(fmt.Sprint("token-", u.id))); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = pool.Exec(ctx, `INSERT INTO social_posts (id,author_id,audience,body_public) OVERRIDING SYSTEM VALUE VALUES(50,20,'public','Public'),(52,10,'public','Own')`); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO social_posts (id,author_id,audience,body_sealed,key_id) OVERRIDING SYSTEM VALUE VALUES(51,20,'followers','sealed','test')`); err != nil {
		t.Fatal(err)
	}
	mux := httpapiTestMux(s, pool, cipher)
	return s, ctx, func(method, path, body string, user int64) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if user != 0 {
			req.Header.Set("Authorization", fmt.Sprint("Bearer token-", user))
		}
		req.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		return response
	}
}

func status(err error) int {
	if err == nil {
		return 200
	}
	if e, ok := err.(*httpapi.Error); ok {
		return e.Status
	}
	return 500
}

func TestReportAccessAndValidation(t *testing.T) {
	s, ctx, _ := reportFixture(t)
	for _, c := range []struct {
		kind             string
		id               int64
		reason, category string
		want             int
	}{
		{"post", 999, "bad", "spam", 404}, {"post", 51, "bad", "spam", 404}, {"post", 52, "bad", "spam", 400},
		{"user", 10, "bad", "spam", 400}, {"user", 999, "bad", "spam", 404}, {"message", 1, "bad", "spam", 400},
		{"post", 50, "   ", "other", 422}, {"post", 50, strings.Repeat("я", 1001), "other", 422}, {"post", 50, "bad", "fake", 400},
	} {
		_, err := s.CreateReport(ctx, 10, c.kind, c.id, c.reason, c.category)
		if got := status(err); got != c.want {
			t.Fatalf("%+v: got %d %v", c, got, err)
		}
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks (blocker_id,blocked_id) VALUES(20,10)`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateReport(ctx, 10, "post", 50, "bad", "spam"); status(err) != 404 {
		t.Fatal("blocked post accepted", err)
	}
}

func TestArtworkReportsAndVisibilityActions(t *testing.T) {
	s, ctx, request := reportFixture(t)
	if _, err := s.pool.Exec(ctx, `INSERT INTO art_posts (id,author_id,title) OVERRIDING SYSTEM VALUE VALUES (50,20,'Art report fixture')`); err != nil {
		t.Fatal(err)
	}
	post := request("POST", "/api/v1/reports", `{"target_kind":"art_post","target_id":"50","category":"spam"}`, 10)
	profile := request("POST", "/api/v1/reports", `{"target_kind":"art_profile","target_id":"20","category":"spam"}`, 10)
	if post.Code != 200 || profile.Code != 200 {
		t.Fatal(post.Code, post.Body.String(), profile.Code, profile.Body.String())
	}
	if w := request("POST", "/api/v1/mod/art/posts/50/hide", "", 10); w.Code != 403 {
		t.Fatal("regular user could hide art", w.Code)
	}
	if w := request("POST", "/api/v1/mod/art/posts/50/hide", "", 30); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request("GET", "/api/v1/mod/reports", "", 30); w.Code != 200 || !strings.Contains(w.Body.String(), `"target_hidden":true`) {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request("POST", "/api/v1/mod/art/posts/50/restore", "", 40); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestResolvedCommentReportCanRestore(t *testing.T) {
	s, ctx, request := reportFixture(t)
	if _, err := s.pool.Exec(ctx, `INSERT INTO art_posts (id,author_id,title) OVERRIDING SYSTEM VALUE VALUES (50,20,'Art');
 INSERT INTO art_comments (id,post_id,author_id,body) OVERRIDING SYSTEM VALUE VALUES (50,50,20,'Test comment');`); err != nil {
		t.Fatal(err)
	}
	w := request("POST", "/api/v1/reports", `{"target_kind":"art_comment","target_id":"50","category":"spam"}`, 10)
	var created struct{ ID string }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &created) != nil || created.ID == "" {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, step := range []struct{ path, body string }{
		{"/api/v1/mod/art/comments/50/hide", `{"reason":"Example reason"}`},
		{"/api/v1/mod/reports/" + created.ID + "/resolve", `{"state":"resolved"}`},
	} {
		if w := request("POST", step.path, step.body, 30); w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	path := "/api/v1/mod/reports?state=resolved"
	if w := request("GET", path, "", 30); !strings.Contains(w.Body.String(), `"target_hidden":true`) {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request("POST", "/api/v1/mod/art/comments/50/restore", "", 30); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request("GET", path, "", 30); !strings.Contains(w.Body.String(), `"target_hidden":false`) {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestArtCommentReportRequiresArtRules(t *testing.T) {
	s, ctx, _ := reportFixture(t)
	if _, err := s.pool.Exec(ctx, `INSERT INTO user_settings(user_id,srunal_rules_version) VALUES (10,1)
		ON CONFLICT(user_id) DO UPDATE SET srunal_rules_version=1,art_rules_version=0`); err != nil {
		t.Fatal(err)
	}
	authService := auth.NewService(&postgres.Pool{Pool: s.pool}, nil, nil, time.Hour)
	authService.EnforceRules()
	mux := http.NewServeMux()
	NewHandler(s, authService).Register(mux)
	req := httptest.NewRequest("POST", "/api/v1/reports", strings.NewReader(`{"target_kind":"art_comment","target_id":"50","category":"spam"}`))
	req.Header.Set("Authorization", "Bearer token-10")
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "rules_required") {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestPersonalModerationHistory(t *testing.T) {
	s, ctx, request := reportFixture(t)
	if err := s.HideTarget(ctx, 30, "post", 50, "Public reason"); err != nil {
		t.Fatal(err)
	}
	if err := s.Warn(ctx, 30, 20, "Warning reason"); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/me/moderation?section=hidden"
	w := request("GET", path, "", 20)
	if w.Code != 200 || w.Header().Get("Cache-Control") != "private, no-store" || !strings.Contains(w.Body.String(), "Public reason") {
		t.Fatal(w.Code, w.Body.String())
	}
	w = request("GET", path+"&user_id=20", "", 10)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"items":[]`) {
		t.Fatal(w.Code, w.Body.String())
	}
	w = request("GET", "/api/v1/me/moderation?section=penalties", "", 20)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "Warning reason") {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestReportsEncryptDeduplicateAndResolveAuthor(t *testing.T) {
	s, ctx, _ := reportFixture(t)
	const text = "Private report details"
	first, err := s.CreateReport(ctx, 10, "post", 50, text, "privacy")
	if err != nil {
		t.Fatal(err)
	}
	var stored string
	var ciphertext []byte
	if err = s.pool.QueryRow(ctx, `SELECT reason,reason_sealed FROM social_reports WHERE id=$1`, first.ID).Scan(&stored, &ciphertext); err != nil {
		t.Fatal(err)
	}
	if stored != "[encrypted]" || bytes.Contains(ciphertext, []byte(text)) {
		t.Fatal("report text stored as plaintext")
	}
	var wg sync.WaitGroup
	failures := make(chan error, 16)
	for range 16 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := s.CreateReport(ctx, 10, "post", 50, "different text", "spam")
			if err != nil || r.ID != first.ID {
				failures <- fmt.Errorf("duplicate: %v %v", r, err)
			}
		}()
	}
	wg.Wait()
	close(failures)
	for err := range failures {
		t.Error(err)
	}
	list, err := s.Reports(ctx, "open", 21, 0)
	if err != nil || len(list) != 1 {
		t.Fatal(list, err)
	}
	r := list[0]
	if r.Reason != text || r.TargetUserID != 20 || r.TargetName != "Person20" {
		t.Fatalf("wrong author/decryption: %+v", r)
	}
}

func TestReportQuotaAndLegacyEncryption(t *testing.T) {
	s, ctx, _ := reportFixture(t)
	for i := int64(0); i < 6; i++ {
		if _, err := s.pool.Exec(ctx, `INSERT INTO social_posts (id,author_id,audience,body_public) OVERRIDING SYSTEM VALUE VALUES($1,20,'public','test')`, 100+i); err != nil {
			t.Fatal(err)
		}
		_, err := s.CreateReport(ctx, 10, "post", 100+i, "spam", "spam")
		want := 200
		if i == 5 {
			want = 429
		}
		if status(err) != want {
			t.Fatalf("quota %d: %v", i, err)
		}
	}
	if _, err := s.CreateReport(ctx, 10, "post", 100, "repeat", "spam"); err != nil {
		t.Fatal("duplicate consumed quota", err)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_reports (reporter_id,target_kind,target_id,reason) VALUES(50,'post',50,'Legacy private text')`); err != nil {
		t.Fatal(err)
	}
	if err := s.EncryptLegacyReports(ctx); err != nil {
		t.Fatal(err)
	}
	if err := s.EncryptLegacyReports(ctx); err != nil {
		t.Fatal(err)
	}
	list, err := s.Reports(ctx, "open", 21, 0)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, r := range list {
		if r.ReporterID == 50 {
			found = r.Reason == "Legacy private text"
		}
	}
	if !found {
		t.Fatal("legacy content lost")
	}
}

func TestReportHTTPRolesPaginationAndSanctions(t *testing.T) {
	s, ctx, request := reportFixture(t)
	if r := request("POST", "/api/v1/reports", `{"target_kind":"post","target_id":"50","category":"spam"}`, 0); r.Code != 401 {
		t.Fatal(r.Code, r.Body)
	}
	if r := request("GET", "/api/v1/mod/reports", "", 10); r.Code != 403 {
		t.Fatal(r.Code, r.Body)
	}
	if r := request("POST", "/api/v1/reports", `{"target_kind":"post","target_id":"50","category":"spam"}`, 10); r.Code != 200 {
		t.Fatal(r.Code, r.Body)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_reports (reporter_id,target_kind,target_id,reason,state) SELECT 10,'post',n,'Legacy','resolved' FROM generate_series(100,123)n`); err != nil {
		t.Fatal(err)
	}
	decode := func(url string) struct {
		Reports []map[string]any
		Next    string `json:"next_before"`
	} {
		r := request("GET", url, "", 30)
		if r.Code != 200 {
			t.Fatal(r.Code, r.Body)
		}
		var data struct {
			Reports []map[string]any
			Next    string `json:"next_before"`
		}
		if err := json.Unmarshal(r.Body.Bytes(), &data); err != nil {
			t.Fatal(err)
		}
		return data
	}
	first := decode("/api/v1/mod/reports?state=resolved")
	if _, leaked := first.Reports[0]["reporter_id"]; leaked {
		t.Fatal("reporter identity leaked")
	}
	if len(first.Reports) != 20 || first.Next == "" {
		t.Fatal("unbounded/missing page", first)
	}
	last := decode("/api/v1/mod/reports?state=resolved&before=" + first.Next)
	if len(last.Reports) != 4 || last.Next != "" {
		t.Fatal(last)
	}
	for _, id := range []string{"30", "40"} {
		r := request("POST", "/api/v1/mod/users/"+id+"/mute", `{"reason":"test reason","duration_hours":24}`, 30)
		if r.Code < 400 {
			t.Fatal("staff sanction accepted", id)
		}
	}
	if r := request("POST", "/api/v1/mod/users/20/mute", `{"report_id":"1","reason":"test reason","duration_hours":-1}`, 30); r.Code != 400 {
		t.Fatal(r.Code, r.Body)
	}
	if r := request("POST", "/api/v1/mod/users/20/warn", `{"report_id":"1","note":"Reviewed report"}`, 30); r.Code != 200 {
		t.Fatal(r.Code, r.Body)
	}
	if r := request("POST", "/api/v1/mod/users/50/warn", `{"report_id":"1","note":"Wrong author"}`, 30); r.Code != 404 {
		t.Fatal("post ID was accepted as a user ID", r.Code, r.Body)
	}
	if r := request("POST", "/api/v1/mod/users/20/warn", `{"note":"Old client"}`, 30); r.Code != 400 {
		t.Fatal("old unbound action accepted", r.Code)
	}
	if err := s.Warn(ctx, 30, 40, "Cannot warn admin"); status(err) != 403 {
		t.Fatal("moderator sanctioned admin", err)
	}
	var target int64
	if err := s.pool.QueryRow(ctx, `SELECT target_id FROM social_moderation_actions WHERE action='warn'`).Scan(&target); err != nil || target != 20 {
		t.Fatal("wrong user warned", target, err)
	}
}

func TestHideAndAuditCommitTogether(t *testing.T) {
	s, ctx, _ := reportFixture(t)
	_, err := s.pool.Exec(ctx, `CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END $$;
 CREATE TRIGGER reject_audit BEFORE INSERT ON social_moderation_actions FOR EACH ROW EXECUTE FUNCTION reject_audit()`)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.HideTarget(ctx, 30, "post", 50, "test"); err == nil {
		t.Fatal("expected audit failure")
	}
	var hidden bool
	if err = s.pool.QueryRow(ctx, `SELECT hidden_at IS NOT NULL FROM social_posts WHERE id=50`).Scan(&hidden); err != nil || hidden {
		t.Fatal("hidden without audit", hidden, err)
	}
}

func httpapiTestMux(s *Service, pool *pgxpool.Pool, cipher *secure.Cipher) *http.ServeMux {
	mux := http.NewServeMux()
	NewHandler(s, auth.NewService(&postgres.Pool{Pool: pool}, nil, cipher, time.Hour)).Register(mux)
	return mux
}
