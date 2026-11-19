package auth

import (
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"sync"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

const maxLoginAddresses = 8192

// loginLimiter caps how often one address may attempt a login.
//
// The signature check already rejects a forged initData, but without a cap a
// caller can still burn CPU on HMAC verification for free. A fixed window is
// enough here: the goal is to stop a flood, not to meter a legitimate client,
// and a real Mini App logs in once per session.
type loginLimiter struct {
	mu           sync.Mutex
	window       time.Duration
	limit        int
	trustProxyIP bool
	seen         map[string]int
	resetAt      time.Time
}

func newLoginLimiter(limit int, window time.Duration, trustProxyIP bool) *loginLimiter {
	return &loginLimiter{window: window, limit: limit, trustProxyIP: trustProxyIP, seen: make(map[string]int), resetAt: time.Now().Add(window)}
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
	count := l.seen[address]
	if count >= l.limit || count == 0 && len(l.seen) >= maxLoginAddresses {
		return false, l.resetAt.Sub(now)
	}
	l.seen[address] = count + 1
	return true, 0
}

func clientAddress(r *http.Request, trustProxyIP bool) string {
	if trustProxyIP {
		forwarded := r.Header.Values("X-Real-IP")
		if len(forwarded) == 1 {
			if addr, err := netip.ParseAddr(forwarded[0]); err == nil && addr.Zone() == "" {
				return addr.Unmap().String()
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// guard wraps a login handler with the limiter.
func (l *loginLimiter) guard(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ok, wait := l.allow(clientAddress(r, l.trustProxyIP))
		if !ok {
			w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
			httpapi.WriteError(w, &httpapi.Error{Status: http.StatusTooManyRequests, Code: "login_rate_limited", Message: "Слишком много попыток входа. Попробуйте через минуту."})
			return
		}
		next(w, r)
	}
}
