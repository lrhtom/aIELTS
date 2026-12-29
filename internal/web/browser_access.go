package web

import (
	"github.com/lrhtom/aIELTS_backend/internal/media"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

const (
	studentPortal = "student"
	teacherPortal = "teacher"
)

// Public forms still enforce their own CSRF, one-time token or bootstrap checks.
func publicBrowserPath(c *gin.Context) bool {
	path := c.Request.URL.Path
	switch path {
	case "/healthz", manifestPath, serviceWorkerPath, pwaScriptPath, "/favicon.ico",
		"/login", "/login/totp", "/register", "/setup", "/forgot-password", "/reset-password",
		"/verify-email", "/confirm-email-change", "/unsubscribe", "/auth/oidc/start", "/auth/oidc/callback",
		"/api/v1/session", "/api/v1/unsubscribe", "/api/v1/auth/session", "/api/v1/auth/registration",
		"/api/v1/auth/login", "/api/v1/auth/totp", "/api/v1/auth/register", "/api/v1/auth/setup",
		"/api/v1/auth/oidc", "/api/v1/auth/send-code", "/api/v1/auth/forgot-password",
		"/api/v1/auth/reset-password", "/api/v1/auth/verify-email", "/api/v1/auth/confirm-email-change":
		return true
	}
	return strings.HasPrefix(path, "/assets/") || strings.HasPrefix(path, "/static/")
}

func (s *Server) accountPortal(c *gin.Context, u *store.User) string {
	if u.Role == store.RoleAdmin {
		return store.RoleAdmin
	}
	if s.ieltsAccounts && store.IsInstructor(c.Request.Context(), s.db, u.ID) {
		return teacherPortal
	}
	return studentPortal
}

func portalHome(portal string) string {
	switch portal {
	case store.RoleAdmin:
		return "/admin-portal"
	case teacherPortal:
		return "/teacher-portal"
	default:
		return "/"
	}
}

func pagePortal(path string) string {
	first, _, _ := strings.Cut(strings.TrimPrefix(path, "/"), "/")
	switch first {
	case "admin", "admin-portal", "console":
		return store.RoleAdmin
	case "teacher-portal":
		return teacherPortal
	case "":
		return studentPortal
	}
	return ""
}

// Session resolution already verified the cookie, expiry, revocation and account status.
// Fail closed before dispatch, including the SPA catch-all and unsafe methods.
func (s *Server) browserAccess(c *gin.Context) {
	if !s.ieltsAccounts || publicBrowserPath(c) {
		return
	}
	path := c.Request.URL.Path
	u, ok := auth.CurrentUser(c)
	c.Header("Cache-Control", "private, no-store")
	if !ok {
		if isAPIPath(path) || isStaticOrMediaPath(path) || c.Request.Method != http.MethodGet {
			apiAuthError(c, http.StatusUnauthorized, "unauthorized", "Authentication required.")
			return
		}
		to := "/login"
		if role := pagePortal(path); role == teacherPortal || role == store.RoleAdmin {
			to += "?role=" + role
		}
		c.Redirect(http.StatusSeeOther, to)
		c.Abort()
		return
	}
	if required := pagePortal(path); required != "" {
		if portal := s.accountPortal(c, u); portal != required {
			c.Redirect(http.StatusSeeOther, portalHome(portal))
			c.Abort()
		}
	}
}

const (
	settingKeyMediaUserQuotaBytes = media.SettingKeyMediaUserQuotaBytes
	envMediaUserQuotaBytes        = media.EnvMediaUserQuotaBytes
)

func (s *Server) requireUser(c *gin.Context) (*store.User, bool) {
	u, ok := auth.CurrentUser(c)
	if !ok {
		c.Redirect(http.StatusSeeOther, "/login")
	}
	return u, ok
}

func parsePage(raw string) int {
	n, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || n < 1 {
		return 1
	}
	return n
}
