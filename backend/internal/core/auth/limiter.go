package auth

import (
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// loginLimiter caps how often one address may attempt a login.
//
// The signature check already rejects a forged initData, but without a cap a
// caller can still burn CPU on HMAC verification for free. A fixed window is
// enough here: the goal is to stop a flood, not to meter a legitimate client,
// and a real Mini App logs in once per session.
type loginLimiter struct {
	mu      sync.Mutex
	window  time.Duration
	limit   int
	seen    map[string]int
	resetAt time.Time
}

func newLoginLimiter(limit int, window time.Duration) *loginLimiter {
	return &loginLimiter{window: window, limit: limit, seen: make(map[string]int), resetAt: time.Now().Add(window)}
}

// allow reports whether this address may try again, and how long to wait.
func (l *loginLimiter) allow(address string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if now.After(l.resetAt) {
		l.seen = make(map[string]int)
		l.resetAt = now.Add(l.window)
	}
	if l.seen[address] >= l.limit {
		return false, time.Until(l.resetAt)
	}
	l.seen[address]++
	return true, 0
}

// clientAddress is the address Caddy forwarded, never the header a client sent.
func clientAddress(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// guard wraps a login handler with the limiter.
func (l *loginLimiter) guard(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ok, wait := l.allow(clientAddress(r))
		if !ok {
			w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
			http.Error(w, "too many attempts", http.StatusTooManyRequests)
			return
		}
		next(w, r)
	}
}
