package web

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/i18n"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// Existing administrator decisions always take precedence over local defaults.
func (s *Server) registrationPolicy(settings map[string]string) string {
	raw, exists := settings[auth.SettingKeyRegistrationPolicy]
	if !exists && s.ieltsAccounts && os.Getenv("AIELTS_OPEN_REGISTRATION") == "1" {
		return auth.PolicyOpen
	}
	return auth.ParseRegistrationPolicy(raw)
}

func (s *Server) registrationAccess(ctx context.Context, email, inviteToken string, now time.Time) (*store.Invite, error) {
	if inviteToken != "" {
		if s.invites == nil {
			return nil, store.ErrInviteNotFound
		}
		return s.invites.Validate(ctx, inviteToken, email, now)
	}
	settings, err := store.LoadSettings(ctx, s.db)
	if err != nil {
		return nil, err
	}
	allowlist := auth.ParseEmailAllowlist(settings[auth.SettingKeyEmailAllowlist])
	if len(allowlist) > 0 && strings.HasSuffix(email, store.NoMailboxSuffix) {
		return nil, auth.ErrEmailDomainNotAllowed
	}
	return nil, auth.DecideRegistration(s.registrationPolicy(settings), email, allowlist)
}

func (s *Server) sendRegistrationCode(c *gin.Context) {
	if !s.ieltsAccounts {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	var req struct{ Username, Email, Invite string }
	if c.ShouldBindJSON(&req) != nil {
		studyError(c, 400, "invalid_request")
		return
	}
	email, username := store.NormalizeEmail(req.Email), strings.TrimSpace(req.Username)
	if s.anonRateLimited(c, email) {
		apiAuthError(c, 429, "rate_limited", "Too many requests.")
		return
	}
	if username == "" || len(username) > 150 || len(email) > 254 || !auth.ValidEmail(email) || strings.HasSuffix(email, store.NoMailboxSuffix) {
		studyError(c, 400, "invalid_request")
		return
	}
	ctx := c.Request.Context()
	now := time.Now().UTC()
	admins, err := s.users.CountActiveAdmins(ctx)
	if err != nil || admins == 0 {
		apiAuthError(c, 403, "registration_closed", "Registration is unavailable.")
		return
	}
	if _, err := s.registrationAccess(ctx, email, strings.TrimSpace(req.Invite), now); err != nil {
		s.writeRegistrationError(c, registrationOutcome{Status: 403, Code: registrationDenialCode(err)})
		return
	}
	if !s.securityMailReady() || s.mail == nil || s.secrets == nil {
		apiAuthError(c, 503, "mail_not_configured", "Mail service unavailable.")
		return
	}
	var count int64
	if err := s.db.WithContext(ctx).Model(&store.User{}).Where("username = ? OR email = ?", username, email).Count(&count).Error; err != nil {
		studyError(c, 500, "internal_error")
		return
	}
	if count != 0 {
		apiAuthError(c, 409, "create_failed", "Registration unavailable for those details.")
		return
	}
	row, _, err := store.ReserveRegistrationCode(ctx, s.db, s.secrets, username, email, now)
	if errors.Is(err, store.ErrCodeCooldown) {
		c.Header("Retry-After", "60")
		apiAuthError(c, 429, "rate_limited", "Wait before requesting another code.")
		return
	}
	if err != nil {
		studyError(c, 500, "internal_error")
		return
	}
	loc := i18n.FromContext(ctx)
	err = s.mail.EnqueueRegistration(ctx, email, loc.T("signup.code.subject"), loc.Tf("signup.code.body", map[string]any{"code": row.Nonce}), row.Nonce)
	if err != nil {
		s.db.WithContext(context.WithoutCancel(ctx)).Where("email = ? AND nonce = ?", email, row.Nonce).Delete(&store.RegistrationChallenge{})
		apiAuthError(c, 502, "mail_delivery_failed", "Mail delivery failed.")
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(200, gin.H{"sent": true, "retry_after": 60})
}
