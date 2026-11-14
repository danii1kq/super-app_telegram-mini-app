package store_test

import (
	"context"
	"testing"
	"time"

	"github.com/srunal/srunal-go/internal/domain"
	"github.com/srunal/srunal-go/internal/worker"
)

func TestWorkerWakeShutdownAndRecovery(t *testing.T) {
	svc, ctx := testService(t)
	seedDemo(t, svc, ctx)
	if err := svc.EnsureStorage(); err != nil {
		t.Fatal(err)
	}
	if err := svc.Store.SetQueuePaused(ctx, false); err != nil {
		t.Fatal(err)
	}
	svc.Cfg.Worker.GeneratorMode = "builtin"
	svc.Cfg.Worker.PollInterval = time.Hour
	svc.Cfg.Worker.GeneratorTimeout = time.Minute
	svc.Cfg.Worker.GenerationMin, svc.Cfg.Worker.GenerationMax = time.Minute, time.Minute
	created, err := svc.CreateOrder(ctx, form(""), "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Store.Pool().Exec(ctx, `update orders set status = 'queued' where number = $1`, created.Number); err != nil {
		t.Fatal(err)
	}
	start := func() (context.CancelFunc, <-chan struct{}) {
		runCtx, cancel := context.WithCancel(ctx)
		done := make(chan struct{})
		queue := worker.New(svc, svc.Log)
		go func() { defer close(done); queue.Run(runCtx) }()
		return cancel, done
	}
	waitStatus := func(want string) {
		t.Helper()
		deadline := time.After(5 * time.Second)
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for {
			order, err := svc.Store.GetOrder(ctx, created.Number)
			if err != nil {
				t.Fatal(err)
			}
			if order.Status == want {
				return
			}
			select {
			case <-deadline:
				t.Fatalf("status = %s, want %s", order.Status, want)
			case <-ticker.C:
			}
		}
	}
	cancel, done := start()
	t.Cleanup(cancel)
	waitStatus(domain.StatusGenerating)
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("worker did not stop")
	}
	waitStatus(domain.StatusQueued)
	job, err := svc.Store.LatestJob(ctx, created.Number, "")
	if err != nil || job.Status != "failed" {
		t.Fatalf("interrupted job = %+v, %v", job, err)
	}
	// An old worker must not fail or complete the new claim.
	oldJobID := job.ID
	svc.Cfg.Worker.GenerationMin, svc.Cfg.Worker.GenerationMax = time.Millisecond, time.Millisecond
	cancel, done = start()
	t.Cleanup(cancel)
	waitStatus(domain.StatusCompleted)
	cancel()
	<-done
	current, err := svc.Store.LatestJob(ctx, created.Number, "")
	if err != nil || current.Attempt != 2 {
		t.Fatalf("recovered job = %+v, %v", current, err)
	}
	if _, err := svc.Store.FailGeneration(ctx, created.Number, oldJobID, "stale worker"); err == nil {
		t.Fatal("stale worker changed completed order")
	}
}
