package media

import "sync"

var uploadSlot = make(chan struct{}, 1)

// TryAcquireUpload bounds image bodies and decoding across all apps without a waiting queue.
func TryAcquireUpload() (release func(), ok bool) {
	select {
	case uploadSlot <- struct{}{}:
		return sync.OnceFunc(func() { <-uploadSlot }), true
	default:
		return nil, false
	}
}
