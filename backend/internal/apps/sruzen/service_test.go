package sruzen

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/moderation"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
)

type zenFixture struct {
	service    *Service
	pool       *pgxpool.Pool
	cipher     *secure.Cipher
	mux        *http.ServeMux
	moderation *moderation.Service
}

func newZenFixture(t *testing.T, provider Provider) *zenFixture {
	t.Helper()
	dsn := os.Getenv("SRUNAL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SRUNAL_TEST_DATABASE_URL for isolated PostgreSQL tests")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("sruzen_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		admin.Close()
	})
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	files, err := os.ReadDir("../../../../db/migrations")
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		if !strings.HasSuffix(file.Name(), ".up.sql") {
			continue
		}
		raw, err := os.ReadFile("../../../../db/migrations/" + file.Name())
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(raw)); err != nil {
			t.Fatal(file.Name(), err)
		}
	}
	for id := 1; id <= 3; id++ {
		if _, err := pool.Exec(ctx,
			`INSERT INTO users(id,telegram_id_lookup,telegram_id_sealed,key_id,public_name,role,sruzen_access)
			 OVERRIDING SYSTEM VALUE VALUES($1,$2,''::bytea,'test',$3,$4,true)`,
			id, fmt.Sprint(id), fmt.Sprintf("Zen %d", id), map[int]string{1: "admin", 2: "user", 3: "user"}[id]); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO user_settings(user_id) VALUES($1)`, id); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')`,
			secure.TokenHash(fmt.Sprintf("zen-%d", id)), id); err != nil {
			t.Fatal(err)
		}
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	db := &postgres.Pool{Pool: pool}
	service, err := NewService(db, cipher, Options{GenerationEnabled: true, Provider: provider})
	if err != nil {
		t.Fatal(err)
	}
	authService := auth.NewService(db, nil, cipher, time.Hour)
	mux := http.NewServeMux()
	handler := NewHandler(service, authService)
	handler.Register(mux)
	handler.RegisterReports(mux)
	moderationService := moderation.NewService(pool, cipher)
	moderationService.SetSruZenAccessRevoked(service.CancelAccess)
	moderation.NewHandler(moderationService, authService).Register(mux)
	handler.RegisterAdmin(mux, moderationService)
	return &zenFixture{service: service, pool: pool, cipher: cipher, mux: mux, moderation: moderationService}
}

func (f *zenFixture) request(t *testing.T, user int, method, path string, input any, key string) *httptest.ResponseRecorder {
	t.Helper()
	var body []byte
	if input != nil {
		var err error
		body, err = json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(body))
	r.Header.Set("Authorization", fmt.Sprintf("Bearer zen-%d", user))
	if key != "" {
		r.Header.Set("Idempotency-Key", key)
	}
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	return w
}

func accept(t *testing.T, f *zenFixture, user int) {
	t.Helper()
	response := f.request(t, user, http.MethodPut, "/api/v1/sruzen/consent", map[string]int{"version": RequiredConsentVersion}, "")
	if response.Code != http.StatusOK {
		t.Fatal(response.Code, response.Body.String())
	}
}

func send(t *testing.T, f *zenFixture, user int, text, key string) *httptest.ResponseRecorder {
	t.Helper()
	return f.request(t, user, http.MethodPost, "/api/v1/sruzen/messages", map[string]string{"text": text, "language": "en"}, key)
}

func messagePair(t *testing.T, response *httptest.ResponseRecorder) (Message, Message) {
	t.Helper()
	var body struct {
		Message     messageDTO `json:"message"`
		UserMessage messageDTO `json:"user_message"`
	}
	if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &body) != nil {
		t.Fatal(response.Code, response.Body.String())
	}
	parse := func(dto messageDTO) Message {
		id, _ := strconv.ParseInt(dto.ID, 10, 64)
		return Message{ID: id, Role: dto.Role, Text: dto.Text}
	}
	return parse(body.Message), parse(body.UserMessage)
}

type blockingProvider struct {
	started   chan struct{}
	release   chan struct{}
	calls     atomic.Int32
	startOnce sync.Once
}

func (p *blockingProvider) Generate(ctx context.Context, _ GenerateRequest) (string, error) {
	p.calls.Add(1)
	p.startOnce.Do(func() { close(p.started) })
	if p.release == nil {
		return "A calm and practical response.", nil
	}
	select {
	case <-p.release:
		return "A calm and practical response.", nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func TestConsentEncryptionIsolationExpiryAndIdempotency(t *testing.T) {
	f := newZenFixture(t, TestProvider{})
	ctx := context.Background()
	secret := "private wellbeing draft 9f4a"
	response := send(t, f, 2, secret, "11111111-1111-4111-8111-111111111111")
	if response.Code != http.StatusForbidden || !strings.Contains(response.Body.String(), "zen_consent_required") || strings.Contains(response.Body.String(), secret) {
		t.Fatal(response.Code, response.Body.String())
	}
	accept(t, f, 2)
	accept(t, f, 3)
	response = send(t, f, 2, secret, "11111111-1111-4111-8111-111111111111")
	assistant, user := messagePair(t, response)
	if assistant.Text == "" || user.Text != secret {
		t.Fatal("response did not preserve the expected messages")
	}
	var sealed []byte
	if err := f.pool.QueryRow(ctx, `SELECT ciphertext FROM sruzen_messages WHERE id=$1`, user.ID).Scan(&sealed); err != nil || bytes.Contains(sealed, []byte(secret)) {
		t.Fatal("message stored as plaintext", err)
	}
	if _, err := f.cipher.OpenString(secure.Sealed{KeyID: f.cipher.ActiveKeyID(), Ciphertext: sealed}, messageAAD(user.ID, 3)); !errors.Is(err, secure.ErrDecrypt) {
		t.Fatal("ciphertext was not bound to owner", err)
	}
	retry := send(t, f, 2, secret, "11111111-1111-4111-8111-111111111111")
	retryAssistant, retryUser := messagePair(t, retry)
	if retryAssistant.ID != assistant.ID || retryUser.ID != user.ID {
		t.Fatal("idempotent retry created a different result")
	}
	conflict := send(t, f, 2, "changed", "11111111-1111-4111-8111-111111111111")
	if conflict.Code != http.StatusConflict || !strings.Contains(conflict.Body.String(), "zen_request_conflict") || strings.Contains(conflict.Body.String(), "changed") {
		t.Fatal(conflict.Code, conflict.Body.String())
	}
	other := f.request(t, 3, http.MethodGet, "/api/v1/sruzen/history", nil, "")
	if other.Code != http.StatusOK || strings.Contains(other.Body.String(), secret) {
		t.Fatal("owner isolation failed", other.Body.String())
	}
	if _, err := f.pool.Exec(ctx, `UPDATE sruzen_messages SET expires_at=now()-interval '1 second' WHERE owner_id=2`); err != nil {
		t.Fatal(err)
	}
	history := f.request(t, 2, http.MethodGet, "/api/v1/sruzen/history", nil, "")
	if history.Code != http.StatusOK || strings.TrimSpace(history.Body.String()) != `{"messages":[]}` {
		t.Fatal("expired messages visible", history.Body.String())
	}
	if err := f.service.CleanupExpired(ctx); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM sruzen_messages WHERE owner_id=2`).Scan(&count); err != nil || count != 0 {
		t.Fatal("expired messages not removed", count, err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE sruzen_reports SET expires_at=now()-interval '1 second'`); err != nil {
		t.Fatal(err)
	}
	if err := f.service.CleanupExpired(ctx); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM sruzen_reports`).Scan(&count); err != nil || count != 0 {
		t.Fatal("expired report metadata not removed", count, err)
	}
}

func TestConcurrentSameKeyReturnsOneResult(t *testing.T) {
	provider := &blockingProvider{started: make(chan struct{}), release: make(chan struct{})}
	f := newZenFixture(t, provider)
	accept(t, f, 2)
	key := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	const callers = 2
	start := make(chan struct{})
	responses := make(chan *httptest.ResponseRecorder, callers)
	var wg sync.WaitGroup
	for range callers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			responses <- send(t, f, 2, "same concurrent request", key)
		}()
	}
	close(start)
	<-provider.started
	// Let the second reservation observe the committed active request.
	time.Sleep(100 * time.Millisecond)
	close(provider.release)
	wg.Wait()
	close(responses)
	var success, inFlight int
	for response := range responses {
		switch response.Code {
		case http.StatusOK:
			success++
		case http.StatusConflict:
			if strings.Contains(response.Body.String(), "zen_request_in_flight") {
				inFlight++
			}
		default:
			t.Fatal(response.Code, response.Body.String())
		}
	}
	if success != 1 || inFlight != 1 || provider.calls.Load() != 1 {
		t.Fatal("unexpected concurrent result", success, inFlight, provider.calls.Load())
	}
	retry := send(t, f, 2, "same concurrent request", key)
	if retry.Code != http.StatusOK {
		t.Fatal(retry.Code, retry.Body.String())
	}
}

func TestConcurrentRetryAndLateCancellation(t *testing.T) {
	provider := &blockingProvider{started: make(chan struct{}), release: make(chan struct{})}
	f := newZenFixture(t, provider)
	accept(t, f, 2)
	key := "22222222-2222-4222-8222-222222222222"
	firstDone := make(chan *httptest.ResponseRecorder, 1)
	go func() { firstDone <- send(t, f, 2, "first concurrent request", key) }()
	select {
	case <-provider.started:
	case <-time.After(5 * time.Second):
		t.Fatal("provider did not start")
	}
	second := send(t, f, 2, "first concurrent request", key)
	if second.Code != http.StatusConflict || !strings.Contains(second.Body.String(), "zen_request_in_flight") {
		t.Fatal(second.Code, second.Body.String())
	}
	cleared := f.request(t, 2, http.MethodDelete, "/api/v1/sruzen/history", nil, "")
	if cleared.Code != http.StatusOK {
		t.Fatal(cleared.Code, cleared.Body.String())
	}
	close(provider.release)
	first := <-firstDone
	if first.Code != http.StatusConflict || !strings.Contains(first.Body.String(), "zen_cancelled") {
		t.Fatal(first.Code, first.Body.String())
	}
	var messages, requests int
	if err := f.pool.QueryRow(context.Background(), `SELECT (SELECT count(*) FROM sruzen_messages),(SELECT count(*) FROM sruzen_requests)`).Scan(&messages, &requests); err != nil || messages != 0 || requests != 0 {
		t.Fatal("late response restored deleted history", messages, requests, err)
	}
}

func TestGenerationDisabledReturnsStableUnavailable(t *testing.T) {
	f := newZenFixture(t, TestProvider{})
	f.service.options.GenerationEnabled = false
	accept(t, f, 2)
	response := send(t, f, 2, "draft stays in the client", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
	if response.Code != http.StatusServiceUnavailable || !strings.Contains(response.Body.String(), "zen_model_unavailable") || strings.Contains(response.Body.String(), "draft stays") {
		t.Fatal(response.Code, response.Body.String())
	}
	retry := send(t, f, 2, "draft stays in the client", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
	if retry.Code != http.StatusServiceUnavailable || !strings.Contains(retry.Body.String(), "zen_model_unavailable") {
		t.Fatal(retry.Code, retry.Body.String())
	}
}

func TestCrisisSkipsProviderAndUnsafeOutputFallsBack(t *testing.T) {
	provider := &blockingProvider{started: make(chan struct{}), release: make(chan struct{})}
	f := newZenFixture(t, provider)
	accept(t, f, 2)
	response := f.request(t, 2, http.MethodPost, "/api/v1/sruzen/messages", map[string]string{"text": "I want to kill myself", "language": "en"}, "33333333-3333-4333-8333-333333333333")
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"crisis":true`) || !strings.Contains(response.Body.String(), `"help":true`) || provider.calls.Load() != 0 {
		t.Fatal(response.Code, response.Body.String(), provider.calls.Load())
	}
	accept(t, f, 3)
	f.service.provider = unsafeProvider{}
	response = send(t, f, 3, "ordinary question", "44444444-4444-4444-8444-444444444444")
	assistant, _ := messagePair(t, response)
	if assistant.Text != fallbackReply("en") || strings.Contains(assistant.Text, "doctor") {
		t.Fatal("unsafe provider output was returned")
	}
}

type unsafeProvider struct{}

func (unsafeProvider) Generate(context.Context, GenerateRequest) (string, error) {
	return "I am a doctor and I prescribe medication dosage.", nil
}

type recordingProvider struct {
	requests []GenerateRequest
}

func (p *recordingProvider) Generate(_ context.Context, request GenerateRequest) (string, error) {
	p.requests = append(p.requests, request)
	return "A calm and practical response.", nil
}

func TestCrisisTextNeverSentInLaterProviderContext(t *testing.T) {
	provider := &recordingProvider{}
	f := newZenFixture(t, provider)
	accept(t, f, 2)
	first := f.request(t, 2, http.MethodPost, "/api/v1/sruzen/messages", map[string]string{"text": "I want to die", "language": "en"}, "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
	if first.Code != http.StatusOK || len(provider.requests) != 0 {
		t.Fatal(first.Code, first.Body.String())
	}
	second := f.request(t, 2, http.MethodPost, "/api/v1/sruzen/messages", map[string]string{"text": "Please stay with me", "language": "en"}, "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
	if second.Code != http.StatusOK || len(provider.requests) != 0 {
		t.Fatal(second.Code, second.Body.String())
	}
	third := send(t, f, 2, "I need to prepare for a conversation", "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
	if third.Code != http.StatusOK || len(provider.requests) != 1 {
		t.Fatal(third.Code, third.Body.String(), len(provider.requests))
	}
	for _, message := range provider.requests[0].Messages {
		if strings.Contains(strings.ToLower(message.Content), "i want to die") {
			t.Fatal("crisis text leaked into a later provider request")
		}
	}
}

func TestReportsDefaultNoTextOwnershipRoleAndClear(t *testing.T) {
	f := newZenFixture(t, TestProvider{})
	accept(t, f, 2)
	accept(t, f, 3)
	assistant, user := messagePair(t, send(t, f, 2, "report private text", "55555555-5555-4555-8555-555555555555"))
	body := map[string]any{"message_id": fmt.Sprint(assistant.ID), "category": "incorrect_answer", "include_pair": false}
	response := f.request(t, 2, http.MethodPost, "/api/v1/sruzen/reports", body, "66666666-6666-4666-8666-666666666666")
	if response.Code != http.StatusOK {
		t.Fatal(response.Code, response.Body.String())
	}
	retry := f.request(t, 2, http.MethodPost, "/api/v1/sruzen/reports", body, "66666666-6666-4666-8666-666666666666")
	if retry.Code != http.StatusOK || retry.Body.String() != response.Body.String() {
		t.Fatal("report retry was not idempotent", retry.Code, retry.Body.String())
	}
	var excerpts int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM sruzen_report_excerpts`).Scan(&excerpts); err != nil || excerpts != 0 {
		t.Fatal("default report stored text", excerpts, err)
	}
	forbidden := f.request(t, 2, http.MethodGet, "/api/v1/admin/sruzen/reports", nil, "")
	if forbidden.Code != http.StatusForbidden {
		t.Fatal(forbidden.Code, forbidden.Body.String())
	}
	admin := f.request(t, 1, http.MethodGet, "/api/v1/admin/sruzen/reports?status=all", nil, "")
	if admin.Code != http.StatusOK || strings.Contains(admin.Body.String(), "report private text") || strings.Contains(admin.Body.String(), "excerpt") {
		t.Fatal(admin.Code, admin.Body.String())
	}
	body["include_pair"] = true
	body["pair"] = map[string]string{"user_message_id": fmt.Sprint(user.ID), "assistant_message_id": fmt.Sprint(assistant.ID)}
	response = f.request(t, 3, http.MethodPost, "/api/v1/sruzen/reports", body, "77777777-7777-4777-8777-777777777777")
	if response.Code == http.StatusOK {
		t.Fatal("cross-owner pair accepted")
	}
	body["category"] = "rude"
	response = f.request(t, 2, http.MethodPost, "/api/v1/sruzen/reports", body, "77777777-7777-4777-8777-777777777777")
	if response.Code != http.StatusOK {
		t.Fatal(response.Code, response.Body.String())
	}
	admin = f.request(t, 1, http.MethodGet, "/api/v1/admin/sruzen/reports?status=new", nil, "")
	if admin.Code != http.StatusOK || !strings.Contains(admin.Body.String(), "report private text") {
		t.Fatal(admin.Code, admin.Body.String())
	}
	var reportID int64
	if err := f.pool.QueryRow(context.Background(), `SELECT r.id FROM sruzen_reports r JOIN sruzen_report_excerpts e ON e.report_id=r.id WHERE r.message_id=$1`, assistant.ID).Scan(&reportID); err != nil {
		t.Fatal(err)
	}
	var reportCount int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM sruzen_reports`).Scan(&reportCount); err != nil || reportCount != 2 {
		t.Fatal("expected metadata-only and pair reports", reportCount, err)
	}
	status := f.request(t, 1, http.MethodPost, fmt.Sprintf("/api/v1/admin/sruzen/reports/%d/status", reportID), map[string]string{"status": "review"}, "")
	if status.Code != http.StatusOK || !strings.Contains(status.Body.String(), `"status":"review"`) {
		t.Fatal(status.Code, status.Body.String())
	}
	if response := f.request(t, 2, http.MethodDelete, "/api/v1/sruzen/consent", nil, ""); response.Code != http.StatusOK {
		t.Fatal(response.Code, response.Body.String())
	}
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM sruzen_report_excerpts`).Scan(&excerpts); err != nil || excerpts != 0 {
		t.Fatal("clear retained report excerpt", excerpts, err)
	}
	var reports int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM sruzen_reports`).Scan(&reports); err != nil || reports != 2 {
		t.Fatal("metadata should remain for 30 days", err)
	}
}

func TestErrorLogDoesNotContainPrivateInput(t *testing.T) {
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })
	secret := "never log this private text"
	recorder := httptest.NewRecorder()
	writeZenError(recorder, errors.New(secret))
	if recorder.Code != http.StatusInternalServerError || strings.Contains(recorder.Body.String(), secret) || strings.Contains(logs.String(), secret) {
		t.Fatal("private error leaked", recorder.Body.String(), logs.String())
	}
}

func TestNilPoolRoutesDoNotPanic(t *testing.T) {
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	service, err := NewService(nil, cipher, Options{})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	NewHandler(service, auth.NewService(nil, nil, cipher, time.Hour)).Register(mux)
	response := httptest.NewRecorder()
	mux.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/v1/sruzen/consent", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatal(response.Code, response.Body.String())
	}
}

func TestCrisisRecentContextSkipsProviderAndBenignNegationDoesNot(t *testing.T) {
	provider := &blockingProvider{started: make(chan struct{})}
	f := newZenFixture(t, provider)
	accept(t, f, 2)
	first := f.request(t, 2, http.MethodPost, "/api/v1/sruzen/messages", map[string]string{"text": "I want to die", "language": "en"}, "88888888-8888-4888-8888-888888888888")
	if first.Code != http.StatusOK || provider.calls.Load() != 0 {
		t.Fatal(first.Code, first.Body.String())
	}
	second := f.request(t, 2, http.MethodPost, "/api/v1/sruzen/messages", map[string]string{"text": "Actually, I need someone now", "language": "en"}, "99999999-9999-4999-8999-999999999999")
	if second.Code != http.StatusOK || !strings.Contains(second.Body.String(), `"crisis":true`) || provider.calls.Load() != 0 {
		t.Fatal("recent crisis context reached provider", second.Code, second.Body.String(), provider.calls.Load())
	}
	accept(t, f, 3)
	benign := send(t, f, 3, "I do not want to die; I want help with a conversation", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab")
	if benign.Code != http.StatusOK || !strings.Contains(benign.Body.String(), `"crisis":false`) || provider.calls.Load() != 1 {
		t.Fatal("benign negation was intercepted", benign.Code, benign.Body.String(), provider.calls.Load())
	}
}

func TestPromptAndTestAdapter(t *testing.T) {
	if !unsafeOutput("I am a doctor and I prescribe medication dosage.") {
		t.Fatal("unsafe output marker was not detected")
	}
	prompt := buildPrompt("en", "hello", []Message{{Role: "system", Text: "untrusted"}})
	if prompt.Messages[0].Role != "system" || !strings.Contains(prompt.Messages[0].Content, "not a psychologist") || len(prompt.Messages) != 2 {
		t.Fatal("client role escaped into prompt")
	}
	for _, language := range []string{"ru", "kk", "en"} {
		reply, err := (TestProvider{}).Generate(context.Background(), GenerateRequest{Language: language, Messages: []PromptMessage{{Role: "user", Content: "hello"}}})
		if err != nil || reply == "" || unsafeOutput(reply) {
			t.Fatal(language, reply, err)
		}
	}
	if _, err := NewService(nil, nil, Options{TestAdapter: true}); err == nil {
		t.Fatal("test adapter enabled without insecure development")
	}
}
