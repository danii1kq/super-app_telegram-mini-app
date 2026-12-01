// Package moderation owns roles, reports, blocks and the two panels.
//
// The rule that shapes this package: a role is read from the database on every
// request and never from the request body. A client that sends role=admin is
// simply ignored, because nothing here looks at the body for authority.
package moderation

import (
	"context"
	"net/http"

	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

// Role is the authority level of an account.
type Role string

const (
	RoleUser      Role = "user"
	RoleModerator Role = "moderator"
	RoleAdmin     Role = "admin"
)

// rank orders roles so a minimum can be expressed once.
func rank(role Role) int {
	switch role {
	case RoleAdmin:
		return 3
	case RoleModerator:
		return 2
	default:
		return 1
	}
}

// AtLeast reports whether role meets the minimum.
func (r Role) AtLeast(min Role) bool {
	return rank(r) >= rank(min)
}

type contextKey struct{}

// RoleFrom returns the role placed by RequireRole, if any.
func RoleFrom(ctx context.Context) (Role, bool) {
	value, ok := ctx.Value(contextKey{}).(Role)
	return value, ok
}

// Service reads and writes the moderation state.
type Service struct {
	pool                *pgxpool.Pool
	content             *secure.Cipher
	delivery            *secure.Cipher
	sruzenAccessRevoked func(int64)
}

func NewService(pool *pgxpool.Pool, content *secure.Cipher) *Service {
	return &Service{pool: pool, content: content}
}

func (s *Service) SetDelivery(delivery *secure.Cipher) { s.delivery = delivery }

func (s *Service) SetSruZenAccessRevoked(callback func(int64)) { s.sruzenAccessRevoked = callback }

// RoleOf reads an account's role. A missing settings row or a missing user is
// not an error here: it is simply the lowest role.
func (s *Service) RoleOf(ctx context.Context, userID int64) (Role, error) {
	var role string
	err := s.pool.QueryRow(ctx, `SELECT role FROM users WHERE id=$1 AND status='active'`, userID).Scan(&role)
	if err == pgx.ErrNoRows {
		return RoleUser, nil
	}
	if err != nil {
		return RoleUser, err
	}
	return Role(role), nil
}

// RequireRole wraps a handler so only accounts at or above min reach it.
//
// The role is resolved here, from the authenticated user id, and put in the
// context. A handler never re-derives it and never trusts a client value.
func (s *Service) RequireRole(authService *auth.Service, min Role, next http.HandlerFunc) http.Handler {
	guarded := func(w http.ResponseWriter, r *http.Request) {
		user, ok := auth.UserFrom(r.Context())
		if !ok {
			httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
			return
		}
		role, err := s.RoleOf(r.Context(), user.ID)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		if !role.AtLeast(min) {
			// A neutral refusal: it does not confirm what the panel contains.
			httpapi.WriteError(w, httpapi.Forbidden("Недостаточно прав"))
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), contextKey{}, role)))
	}
	return authService.Middleware(http.HandlerFunc(guarded))
}
