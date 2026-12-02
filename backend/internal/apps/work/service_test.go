package work

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TestTaskFullPath walks the whole deal: post, offer, pick, submit, confirm.
func TestTaskFullPath(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "customer", "doer")
	customer, doer := ids[0], ids[1]

	task, err := s.Create(ctx, customer, NewTask{
		Title: "Чертёж детали", Category: "drawing", Body: "Нужен чертёж в Компасе, формат А1.",
		BudgetMinor: ptr(int64(1500000)),
	})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if task.State != StateOpen || task.Mine != true {
		t.Fatalf("new task: %#v", task)
	}

	offer, err := s.Offer(ctx, doer, task.ID, NewOffer{PriceMinor: ptr(int64(1200000)), Days: ptr(3), Message: "Сделаю за три дня"})
	if err != nil {
		t.Fatalf("offer: %v", err)
	}
	if offer.State != "active" {
		t.Fatalf("offer state %q", offer.State)
	}

	// Only the author sees the offers.
	if _, err := s.Offers(ctx, doer, task.ID); err == nil {
		t.Fatal("doer saw the offer list")
	}
	offers, err := s.Offers(ctx, customer, task.ID)
	if err != nil || len(offers) != 1 {
		t.Fatalf("offers: %#v %v", offers, err)
	}

	assigned, err := s.Assign(ctx, customer, task.ID, offers[0].ID)
	if err != nil || assigned.State != StateAssigned {
		t.Fatalf("assign: %#v %v", assigned, err)
	}
	if assigned.AssigneeID == nil || *assigned.AssigneeID != doer {
		t.Fatal("assignee not recorded")
	}

	submitted, err := s.Submit(ctx, doer, task.ID)
	if err != nil || submitted.State != StateSubmitted {
		t.Fatalf("submit: %#v %v", submitted, err)
	}
	completed, err := s.Complete(ctx, customer, task.ID)
	if err != nil || completed.State != StateCompleted {
		t.Fatalf("complete: %#v %v", completed, err)
	}
}

// TestTaskCannotOfferToOwnTask covers the self-dealing case.
func TestTaskCannotOfferToOwnTask(t *testing.T) {
	s, ctx := workTestService(t)
	customer := workUser(t, s, ctx, "customer")
	task, err := s.Create(ctx, customer, NewTask{Title: "Схема", Category: "scheme", Body: "Нужна схема электроснабжения."})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Offer(ctx, customer, task.ID, NewOffer{Message: "сам сделаю"}); err == nil {
		t.Fatal("author offered on their own task")
	}
}

// TestTaskConcurrentAssignPicksOne runs two picks at once: exactly one wins.
func TestTaskConcurrentAssignPicksOne(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "customer", "first", "second")
	customer, first, second := ids[0], ids[1], ids[2]

	task, err := s.Create(ctx, customer, NewTask{Title: "Модель", Category: "modeling", Body: "Нужна 3D модель корпуса."})
	if err != nil {
		t.Fatal(err)
	}
	offerA, err := s.Offer(ctx, first, task.ID, NewOffer{Message: "возьмусь первым"})
	if err != nil {
		t.Fatal(err)
	}
	offerB, err := s.Offer(ctx, second, task.ID, NewOffer{Message: "возьмусь вторым"})
	if err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	results := make([]error, 2)
	for index, offerID := range []int64{offerA.ID, offerB.ID} {
		wg.Add(1)
		go func(slot int, id int64) {
			defer wg.Done()
			_, results[slot] = s.Assign(ctx, customer, task.ID, id)
		}(index, offerID)
	}
	wg.Wait()

	wins := 0
	for _, err := range results {
		if err == nil {
			wins++
		}
	}
	if wins != 1 {
		t.Fatalf("expected exactly one winner, got %d (%v)", wins, results)
	}
}

// TestTaskOnlyDoerSubmitsAndOnlyAuthorCompletes checks the two-sided rule.
func TestTaskOnlyDoerSubmitsAndOnlyAuthorCompletes(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "customer", "doer", "stranger")
	customer, doer, stranger := ids[0], ids[1], ids[2]

	task, err := s.Create(ctx, customer, NewTask{Title: "Расчёт", Category: "calc", Body: "Расчёт балки на прочность."})
	if err != nil {
		t.Fatal(err)
	}
	offer, err := s.Offer(ctx, doer, task.ID, NewOffer{Message: "сделаю расчёт"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Assign(ctx, customer, task.ID, offer.ID); err != nil {
		t.Fatal(err)
	}

	if _, err := s.Submit(ctx, stranger, task.ID); err == nil {
		t.Fatal("stranger marked the work ready")
	}
	if _, err := s.Submit(ctx, customer, task.ID); err == nil {
		t.Fatal("author marked the work ready")
	}
	if _, err := s.Submit(ctx, doer, task.ID); err != nil {
		t.Fatalf("doer submit: %v", err)
	}
	if _, err := s.Complete(ctx, doer, task.ID); err == nil {
		t.Fatal("doer confirmed their own work")
	}
	if _, err := s.Complete(ctx, customer, task.ID); err != nil {
		t.Fatalf("author complete: %v", err)
	}
}

// TestTaskReworkReturnsToWork covers the rework loop and its stored reason.
func TestTaskReworkReturnsToWork(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "customer", "doer")
	customer, doer := ids[0], ids[1]

	task, err := s.Create(ctx, customer, NewTask{Title: "Презентация", Category: "slides", Body: "Презентация на 12 слайдов по теме."})
	if err != nil {
		t.Fatal(err)
	}
	offer, err := s.Offer(ctx, doer, task.ID, NewOffer{Message: "сделаю слайды"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Assign(ctx, customer, task.ID, offer.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Submit(ctx, doer, task.ID); err != nil {
		t.Fatal(err)
	}
	back, err := s.RequestRework(ctx, customer, task.ID, "Поправьте слайд 4")
	if err != nil || back.State != StateAssigned {
		t.Fatalf("rework: %#v %v", back, err)
	}
	var note string
	if err := s.pool.QueryRow(ctx,
		`SELECT note FROM work_events WHERE task_id = $1 AND kind = 'rework'`, task.ID,
	).Scan(&note); err != nil || note != "Поправьте слайд 4" {
		t.Fatalf("rework reason: %q %v", note, err)
	}
}

// TestTaskOfferWithdrawAndRepeat covers withdrawing and offering again.
func TestTaskOfferWithdrawAndRepeat(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "customer", "doer")
	customer, doer := ids[0], ids[1]

	task, err := s.Create(ctx, customer, NewTask{Title: "Документы", Category: "docs", Body: "Оформить отчёт по ГОСТ."})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Offer(ctx, doer, task.ID, NewOffer{Message: "первый отклик"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Offer(ctx, doer, task.ID, NewOffer{Message: "второй отклик"}); err == nil {
		t.Fatal("a second live offer was accepted")
	}
	if err := s.Withdraw(ctx, doer, task.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Offer(ctx, doer, task.ID, NewOffer{Message: "отклик после отзыва"}); err != nil {
		t.Fatalf("offer after withdraw: %v", err)
	}
}

// TestTaskResultFileIsPrivate checks that a result file is readable by the two
// parties and nobody else.
func TestTaskResultFileIsPrivate(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "customer", "doer", "stranger")
	customer, doer, stranger := ids[0], ids[1], ids[2]

	task, err := s.Create(ctx, customer, NewTask{Title: "Схема", Category: "scheme", Body: "Схема водоснабжения дома."})
	if err != nil {
		t.Fatal(err)
	}
	offer, err := s.Offer(ctx, doer, task.ID, NewOffer{Message: "сделаю схему"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Assign(ctx, customer, task.ID, offer.ID); err != nil {
		t.Fatal(err)
	}

	content := []byte("%PDF-1.4 test")
	file, err := s.AddFile(ctx, doer, task.ID, "result", "result.pdf", "application/pdf", content)
	if err != nil {
		t.Fatalf("add result: %v", err)
	}
	if _, body, err := s.OpenFile(ctx, customer, task.ID, file.ID); err != nil || string(body) != string(content) {
		t.Fatalf("author read result: %v", err)
	}
	if _, _, err := s.OpenFile(ctx, doer, task.ID, file.ID); err != nil {
		t.Fatalf("doer read result: %v", err)
	}
	if _, _, err := s.OpenFile(ctx, stranger, task.ID, file.ID); err == nil {
		t.Fatal("stranger read the result file")
	}
	// A stranger does not even see it in the list.
	files, err := s.Files(ctx, stranger, task.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range files {
		if item.Kind == "result" {
			t.Fatal("result file listed for a stranger")
		}
	}
}

func TestRetryPublishedTaskAndAcceptedAttachment(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "author", "other")
	input := NewTask{RequestKey: "3bb02787-a3c7-49c6-ada0-ad6c5350e430", Title: "Чертёж", Category: "drawing", Body: "Чертёж вала с допусками."}
	task, err := s.Create(ctx, ids[0], input)
	if err != nil {
		t.Fatal(err)
	}
	replayed, err := s.Create(ctx, ids[0], input)
	if err != nil || replayed.ID != task.ID {
		t.Fatalf("task retry: %v / %v", replayed.ID, err)
	}
	other, err := s.Create(ctx, ids[1], input)
	if err != nil || other.ID == task.ID {
		t.Fatalf("task keys must be scoped to author: %v", err)
	}
	fileKey := "29699ddd-63c2-49bb-a947-b3735ad91314"
	upload := func(author int64) (FileMeta, error) {
		return s.addFile(ctx, author, task.ID, "brief", "brief.pdf", "application/pdf", []byte("%PDF-1.4 brief"), fileKey)
	}
	first, err := upload(ids[0])
	if err != nil {
		t.Fatal(err)
	}
	for i := 1; i < maxFilesTask; i++ {
		if _, err := s.AddFile(ctx, ids[0], task.ID, "brief", "file.pdf", "application/pdf", []byte("%PDF-1.4 another")); err != nil {
			t.Fatal(err)
		}
	}
	again, err := upload(ids[0])
	if err != nil || again.ID != first.ID {
		t.Fatalf("replay after quota is filled: %v / %v", again.ID, err)
	}
	if _, err := upload(ids[1]); err == nil {
		t.Fatal("another account replayed an attachment")
	}
}

// TestTaskFileLimits checks the size and count guards.
func TestTaskFileLimits(t *testing.T) {
	s, ctx := workTestService(t)
	customer := workUser(t, s, ctx, "customer")

	task, err := s.Create(ctx, customer, NewTask{Title: "Чертёж", Category: "drawing", Body: "Чертёж вала с допусками."})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddFile(ctx, customer, task.ID, "brief", "a.exe", "application/x-msdownload", []byte("x")); err == nil {
		t.Fatal("an unsupported format was accepted")
	}
	if _, err := s.AddFile(ctx, customer, task.ID, "brief", "a.pdf", "application/pdf", nil); err == nil {
		t.Fatal("an empty file was accepted")
	}
	for index := 0; index < maxFilesTask; index++ {
		name := "brief" + strconv.Itoa(index) + ".pdf"
		if _, err := s.AddFile(ctx, customer, task.ID, "brief", name, "application/pdf", []byte("data")); err != nil {
			t.Fatalf("file %d: %v", index, err)
		}
	}
	if _, err := s.AddFile(ctx, customer, task.ID, "brief", "extra.pdf", "application/pdf", []byte("data")); err == nil {
		t.Fatal("a fourth file was accepted")
	}
}

// TestTaskRequiresTelegramUsername covers the "no way to reach you" guard.
func TestTaskRequiresTelegramUsername(t *testing.T) {
	s, ctx := workTestService(t)
	customer := workUser(t, s, ctx, "customer")
	if _, err := s.pool.Exec(ctx, `UPDATE users SET username = NULL WHERE id = $1`, customer); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Create(ctx, customer, NewTask{Title: "Схема", Category: "scheme", Body: "Нужна схема вентиляции."}); err == nil {
		t.Fatal("a task was posted without a Telegram username")
	}
}

// TestTaskCancelNotifiesOthers checks that cancelling closes the task and
// queues a notice for the doer, not for the person who cancelled.
func TestTaskCancelNotifiesOthers(t *testing.T) {
	s, ctx := workTestService(t)
	ids := workUsers(t, s, ctx, "customer", "doer")
	customer, doer := ids[0], ids[1]

	task, err := s.Create(ctx, customer, NewTask{Title: "Модель", Category: "modeling", Body: "Модель кронштейна для печати."})
	if err != nil {
		t.Fatal(err)
	}
	offer, err := s.Offer(ctx, doer, task.ID, NewOffer{Message: "сделаю модель"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Assign(ctx, customer, task.ID, offer.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Cancel(ctx, customer, task.ID, "передумал"); err != nil {
		t.Fatalf("cancel: %v", err)
	}
	var count int
	if err := s.pool.QueryRow(ctx,
		`SELECT count(*) FROM notification_delivery WHERE user_id = $1 AND kind = 'work.cancelled'`, doer,
	).Scan(&count); err != nil || count != 1 {
		t.Fatalf("doer notices: %d %v", count, err)
	}
	if err := s.pool.QueryRow(ctx,
		`SELECT count(*) FROM notification_delivery WHERE user_id = $1 AND kind = 'work.cancelled'`, customer,
	).Scan(&count); err != nil || count != 0 {
		t.Fatalf("canceller got %d notices (%v)", count, err)
	}
}

// TestTaskListFiltersAndPaging checks the board query the home screen uses.
func TestTaskListFiltersAndPaging(t *testing.T) {
	s, ctx := workTestService(t)
	customer := workUser(t, s, ctx, "customer")

	for index := 0; index < 5; index++ {
		if _, err := s.Create(ctx, customer, NewTask{
			Title: "Чертёж " + strconv.Itoa(index), Category: "drawing", Body: "Описание задания номер " + strconv.Itoa(index),
		}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Create(ctx, customer, NewTask{Title: "Презентация", Category: "slides", Body: "Описание презентации для защиты."}); err != nil {
		t.Fatal(err)
	}

	all, err := s.List(ctx, customer, "", "", "", 0, 10)
	if err != nil || len(all) != 6 {
		t.Fatalf("all: %d %v", len(all), err)
	}
	drawings, err := s.List(ctx, customer, "", "drawing", "", 0, 10)
	if err != nil || len(drawings) != 5 {
		t.Fatalf("category filter: %d %v", len(drawings), err)
	}
	found, err := s.List(ctx, customer, "", "", "Презентация", 0, 10)
	if err != nil || len(found) != 1 {
		t.Fatalf("search: %d %v", len(found), err)
	}
	first, err := s.List(ctx, customer, "", "", "", 0, 2)
	if err != nil || len(first) != 2 {
		t.Fatalf("first page: %d %v", len(first), err)
	}
	second, err := s.List(ctx, customer, "", "", "", first[1].ID, 2)
	if err != nil || len(second) != 2 {
		t.Fatalf("second page: %d %v", len(second), err)
	}
	if first[1].ID <= second[0].ID {
		t.Fatal("pages overlap")
	}
}

// TestTaskKindsSeparateBoards covers the two listings: a request for help and a
// person offering their service never mix in one board.
func TestTaskKindsSeparateBoards(t *testing.T) {
	s, ctx := workTestService(t)
	customer := workUser(t, s, ctx, "customer")

	help, err := s.Create(ctx, customer, NewTask{
		Title: "Нужен чертёж", Category: "drawing", Body: "Нужен чертёж детали в Компасе.", Kind: KindHelp,
	})
	if err != nil {
		t.Fatal(err)
	}
	service, err := s.Create(ctx, customer, NewTask{
		Title: "Сделаю чертёж", Category: "drawing", Body: "Сделаю чертёж детали в Компасе.", Kind: KindOffer,
	})
	if err != nil {
		t.Fatal(err)
	}
	if help.Kind != KindHelp || service.Kind != KindOffer {
		t.Fatalf("kinds: %q %q", help.Kind, service.Kind)
	}

	helpBoard, err := s.List(ctx, customer, KindHelp, "", "", 0, 10)
	if err != nil || len(helpBoard) != 1 || helpBoard[0].ID != help.ID {
		t.Fatalf("help board: %#v %v", helpBoard, err)
	}
	offerBoard, err := s.List(ctx, customer, KindOffer, "", "", 0, 10)
	if err != nil || len(offerBoard) != 1 || offerBoard[0].ID != service.ID {
		t.Fatalf("offer board: %#v %v", offerBoard, err)
	}
	// An unknown kind is refused, not silently treated as "all".
	if _, err := s.List(ctx, customer, "nonsense", "", "", 0, 10); err == nil {
		t.Fatal("unknown kind was accepted")
	}
}

func ptr[T any](value T) *T { return &value }

func workUser(t *testing.T, s *Service, ctx context.Context, name string) int64 {
	t.Helper()
	var id int64
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO users (telegram_id_lookup, telegram_id_sealed, key_id, public_name, username)
		 VALUES ($1, ''::bytea, 'test', $2, $3) RETURNING id`, name, name, name+"_tg",
	).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func workUsers(t *testing.T, s *Service, ctx context.Context, names ...string) []int64 {
	t.Helper()
	out := make([]int64, 0, len(names))
	for _, name := range names {
		out = append(out, workUser(t, s, ctx, name))
	}
	return out
}

// workTestService builds an isolated schema with the tables SruWork needs.
func workTestService(t *testing.T) (*Service, context.Context) {
	t.Helper()
	dsn := os.Getenv("SRUNAL_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set SRUNAL_TEST_DATABASE_URL for isolated PostgreSQL integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)
	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := "work_test_" + strconv.FormatInt(time.Now().UnixNano(), 36)
	name := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.Exec(ctx, `CREATE SCHEMA `+name); err != nil {
		admin.Close(ctx)
		t.Fatal(err)
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		_, _ = admin.Exec(context.Background(), `DROP SCHEMA `+name+` CASCADE`)
		_ = admin.Close(context.Background())
	})
	for _, file := range []string{"000001_core_identity.up.sql", "000035_work.up.sql", "000038_work_kind.up.sql", "000071_work_portfolio.up.sql", "000081_work_request_keys.up.sql"} {
		migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "migrations", file))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(migration)); err != nil {
			t.Fatalf("%s: %v", file, err)
		}
	}
	for _, statement := range []string{
		`ALTER TABLE user_settings ADD COLUMN bot_notifications_opt_in boolean NOT NULL DEFAULT true`,
		`CREATE TABLE notification_delivery (
			id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
			user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			kind text NOT NULL,
			payload_sealed bytea NOT NULL,
			payload_key_id text NOT NULL,
			dedupe_key text NOT NULL,
			state text NOT NULL DEFAULT 'pending',
			attempts integer NOT NULL DEFAULT 0,
			next_attempt_at timestamptz NOT NULL DEFAULT now(),
			lease_until timestamptz,
			claim_token text,
			last_error text,
			sent_at timestamptz,
			created_at timestamptz NOT NULL DEFAULT now(),
			UNIQUE (user_id, dedupe_key)
		)`,
	} {
		if _, err := pool.Exec(ctx, statement); err != nil {
			t.Fatalf("fixture: %v", err)
		}
	}
	cipher, err := secure.NewCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	service := NewService(&postgres.Pool{Pool: pool}, cipher)
	service.SetDelivery(cipher)
	return service, ctx
}
