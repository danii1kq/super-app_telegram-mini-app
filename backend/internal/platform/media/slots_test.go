package media

import (
	"sync"
	"testing"
	"time"
)

func TestUploadLeaseRejectsConcurrentCallersWithoutWaiting(t *testing.T) {
	release, ok := TryAcquireUpload()
	if !ok {
		t.Fatal("first upload was rejected")
	}
	defer release()
	var workers sync.WaitGroup
	accepted := make(chan bool, 16)
	for range 16 {
		workers.Add(1)
		go func() {
			defer workers.Done()
			next, ok := TryAcquireUpload()
			accepted <- ok
			if ok {
				next()
			}
		}()
	}
	done := make(chan struct{})
	go func() { workers.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("busy uploads waited for the held lease")
	}
	close(accepted)
	for ok := range accepted {
		if ok {
			t.Fatal("a concurrent upload acquired the shared lease")
		}
	}
}

func TestUploadLeaseReleaseCannotReleaseAnotherOwner(t *testing.T) {
	first, ok := TryAcquireUpload()
	if !ok {
		t.Fatal("first upload was rejected")
	}
	defer first()
	first()
	second, ok := TryAcquireUpload()
	if !ok {
		t.Fatal("released lease remained busy")
	}
	defer second()
	first()
	third, ok := TryAcquireUpload()
	if ok {
		third()
		t.Fatal("releasing an old lease freed the current owner's slot")
	}
}
