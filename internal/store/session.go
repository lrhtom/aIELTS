package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// SessionStore wraps the sessions table. A session is server-side state: logout, password change and disabling all revoke through it.
type SessionStore struct {
	db *gorm.DB
}

// NewSessionStore builds the session store.
func NewSessionStore(db *gorm.DB) *SessionStore { return &SessionStore{db: db} }

// Create writes one session row.
func (s *SessionStore) Create(ctx context.Context, sess *Session) error {
	if err := s.db.WithContext(ctx).Create(sess).Error; err != nil {
		return fmt.Errorf("create session: %w", err)
	}
	return nil
}

// Start serializes logins for the aIELTS deployment so a second device
// revokes the previous session atomically. Other aIELTS drivers retain their
// existing multi-session behavior.
func (s *SessionStore) Start(ctx context.Context, sess *Session) error {
	if s.db.Dialector.Name() != "mysql" {
		return s.Create(ctx, sess)
	}
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var user User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ? AND status = ?", sess.UserID, StatusActive).Take(&user).Error; err != nil {
			return err
		}
		if err := s.RevokeAllForUserTx(ctx, tx, sess.UserID, sess.CreatedAt); err != nil {
			return err
		}
		return NewSessionStore(tx).Create(ctx, sess)
	})
}

// ByID fetches a session; returns gorm.ErrRecordNotFound when absent.
func (s *SessionStore) ByID(ctx context.Context, id string) (*Session, error) {
	var sess Session
	if err := s.db.WithContext(ctx).First(&sess, "id = ?", id).Error; err != nil {
		return nil, err
	}
	return &sess, nil
}

// ListActiveForUser returns a user's active sessions: not revoked and not yet expired. Ordering is
// left to the caller because the active-session page puts the current session first.
func (s *SessionStore) ListActiveForUser(ctx context.Context, userID uint64, now time.Time) ([]Session, error) {
	var rows []Session
	if err := s.db.WithContext(ctx).
		Where("user_id = ? AND revoked_at IS NULL AND expires_at > ?", userID, now).
		Order("created_at ASC").
		Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list active sessions: %w", err)
	}
	return rows, nil
}

// Revoke revokes one session (logout). Calling it again on an already revoked session is idempotent.
func (s *SessionStore) Revoke(ctx context.Context, id string, at time.Time) error {
	if err := s.db.WithContext(ctx).Model(&Session{}).
		Where("id = ? AND revoked_at IS NULL", id).
		Update("revoked_at", at).Error; err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	return nil
}

// RevokeAllForUser revokes every active session of a user (password change, disabling, forced sign-out).
func (s *SessionStore) RevokeAllForUser(ctx context.Context, userID uint64, at time.Time) error {
	return s.RevokeAllForUserTx(ctx, s.db, userID, at)
}

// RevokeAllForUserTx revokes all of a user's active sessions in bulk inside the transaction given by the caller.
// A password reset needs it to share one transaction with the password write and the API key revocation, so a failure leaves nothing half revoked.
func (s *SessionStore) RevokeAllForUserTx(ctx context.Context, tx *gorm.DB, userID uint64, at time.Time) error {
	if err := tx.WithContext(ctx).Model(&Session{}).
		Where("user_id = ? AND revoked_at IS NULL", userID).
		Update("revoked_at", at).Error; err != nil {
		return fmt.Errorf("revoke user sessions: %w", err)
	}
	return nil
}

// RevokeAllForUserExcept revokes all of a user's active sessions except keepID.
// The user's own password change on the settings page uses it: other devices are signed out at once while the current session is kept, so the user is not thrown out right after changing the password.
func (s *SessionStore) RevokeAllForUserExcept(ctx context.Context, userID uint64, keepID string, at time.Time) error {
	return s.RevokeAllForUserExceptTx(ctx, s.db, userID, keepID, at)
}

// RevokeAllForUserExceptTx is RevokeAllForUserExcept inside the caller's transaction.
// The first-password flow needs the hash write and the revocation to share one transaction, so a revocation failure cannot leave a password
// written while other devices stay signed in.
func (s *SessionStore) RevokeAllForUserExceptTx(ctx context.Context, tx *gorm.DB, userID uint64, keepID string, at time.Time) error {
	if err := tx.WithContext(ctx).Model(&Session{}).
		Where("user_id = ? AND revoked_at IS NULL AND id <> ?", userID, keepID).
		Update("revoked_at", at).Error; err != nil {
		return fmt.Errorf("revoke user sessions except current: %w", err)
	}
	return nil
}

// Rotate creates replacement and revokes oldID in one transaction, scoped to the same user. A credential change uses
// it so the old session ID stops authenticating while the user stays signed in under the new one; creating the new row
// and revoking the old one together means a failure leaves neither half applied.
func (s *SessionStore) Rotate(ctx context.Context, oldID string, replacement *Session, at time.Time) error {
	if replacement == nil || replacement.ID == "" {
		return fmt.Errorf("rotate session: replacement is required")
	}
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if tx.Dialector.Name() == "mysql" {
			var user User
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ? AND status = ?", replacement.UserID, StatusActive).Take(&user).Error; err != nil {
				return err
			}
		}
		result := tx.Model(&Session{}).
			Where("id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?", oldID, replacement.UserID, at).
			Update("revoked_at", at)
		if result.Error != nil {
			return fmt.Errorf("revoke replaced session: %w", result.Error)
		}
		if result.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		if err := tx.Create(replacement).Error; err != nil {
			return fmt.Errorf("create replacement session: %w", err)
		}
		return nil
	})
}

// Renew extends an active aIELTS session once near expiry. It cannot revive
// sessions invalidated by a competing login, logout or password reset.
func (s *SessionStore) Renew(ctx context.Context, sess *Session, now time.Time, ttl time.Duration) bool {
	if s.db.Dialector.Name() != "mysql" || sess.ExpiresAt.Sub(now) > ttl/4 ||
		!sess.ExpiresAt.After(now) || now.Add(ttl).After(sess.CreatedAt.Add(3*ttl)) {
		return false
	}
	next := now.Add(ttl)
	r := s.db.WithContext(ctx).Model(&Session{}).
		Where("id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at = ? AND expires_at > ?", sess.ID, sess.UserID, sess.ExpiresAt, now).
		Update("expires_at", next)
	if r.Error != nil || r.RowsAffected != 1 {
		return false
	}
	sess.ExpiresAt = next
	return true
}

// Touch limits display-only activity updates. Each request still reads and
// verifies the current session. The SQL condition handles overlapping reads.
func (s *SessionStore) Touch(ctx context.Context, sess *Session, at time.Time) error {
	const interval = time.Minute
	last := sess.CreatedAt
	if sess.LastSeenAt != nil {
		last = *sess.LastSeenAt
	}
	if at.Sub(last) < interval {
		return nil
	}
	return s.db.WithContext(ctx).Model(&Session{}).
		Where("id = ? AND revoked_at IS NULL AND expires_at > ?", sess.ID, at).
		Where("(last_seen_at IS NULL OR last_seen_at <= ?)", at.Add(-interval)).
		Update("last_seen_at", at).Error
}

// DeleteExpired removes expired session rows; called by a background job, and the tests use it to verify expiry reclamation.
func (s *SessionStore) DeleteExpired(ctx context.Context, before time.Time) (int64, error) {
	res := s.db.WithContext(ctx).Where("expires_at <= ?", before).Delete(&Session{})
	if res.Error != nil {
		return 0, fmt.Errorf("delete expired sessions: %w", res.Error)
	}
	return res.RowsAffected, nil
}

// IsNotFound is a narrow wrapper around gorm.ErrRecordNotFound so upper layers need not depend on GORM directly (a minimal consumer-side interface).
func IsNotFound(err error) bool { return errors.Is(err, gorm.ErrRecordNotFound) }
