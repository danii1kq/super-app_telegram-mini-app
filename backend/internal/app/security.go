package app

import (
	"net/http"
	"strings"
)

// miniAppCSP is the Content-Security-Policy of the Mini App shell.
//
// The app loads only its own bundle, the Telegram SDK and its own fonts.
// Telegram Web opens the Mini App in a webview on another origin, so
// frame-ancestors names it explicitly instead of blocking every frame.
const miniAppCSP = "default-src 'self'; " +
	"base-uri 'self'; " +
	"object-src 'none'; " +
	"frame-ancestors 'self' https://web.telegram.org; " +
	"form-action 'self'; " +
	"script-src 'self' https://telegram.org; " +
	"style-src 'self' 'unsafe-inline'; " +
	"font-src 'self' data:; " +
	"img-src 'self' data: blob: https:; " +
	"connect-src 'self'; " +
	"manifest-src 'self'"

// withSecurityHeaders sets the baseline headers on every response.
//
// Caddy sets the same headers in production, but the API must not depend on
// what stands in front of it. A handler that needs a stricter policy, such as
// the SruArt preview page, overwrites it with its own.
//
// The Docgen app is skipped: it is proxied from another service that already
// sends its own headers, and two policies would be merged into one stricter
// set than either service intends.
func withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/docgen") {
			next.ServeHTTP(w, r)
			return
		}
		header := w.Header()
		header.Set("X-Content-Type-Options", "nosniff")
		header.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		header.Set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
		header.Set("X-Frame-Options", "SAMEORIGIN")
		header.Set("Content-Security-Policy", miniAppCSP)
		next.ServeHTTP(w, r)
	})
}
