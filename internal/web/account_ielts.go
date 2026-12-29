package web

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func (s *Server) accountAction(c *gin.Context) {
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	var input struct {
		Account  string `json:"account"`
		Password string `json:"password"`
		Username string `json:"username"`
		Current  string `json:"current"`
	}
	if c.ShouldBindJSON(&input) != nil || u.PublicID != input.Account || u.Username != input.Current || input.Password == "" || len(input.Password) > 1024 {
		c.AbortWithStatus(http.StatusBadRequest)
		return
	}
	ctx := c.Request.Context()
	ip := c.ClientIP()
	if s.loginLimiter != nil {
		if _, err := s.loginLimiter.Wait(ctx, u.Username, ip); err != nil {
			s.writeLoginLimited(c, err, u.Username, ip)
			return
		}
	}
	fresh, err := s.users.ByID(ctx, u.ID)
	if err != nil || fresh.Username != input.Current {
		if s.loginLimiter != nil {
			s.loginLimiter.Release(u.Username, ip)
		}
		c.AbortWithStatus(http.StatusConflict)
		return
	}
	valid, err := s.accounts.VerifyPassword(ctx, fresh, input.Password)
	if err != nil || !valid {
		if s.loginLimiter != nil {
			s.loginLimiter.RecordFailure(u.Username, ip)
		}
		c.JSON(http.StatusForbidden, gin.H{"error": gin.H{"code": "password_invalid"}})
		return
	}
	if s.loginLimiter != nil {
		s.loginLimiter.Reset(u.Username, ip)
	}
	if c.Request.Method == http.MethodDelete {
		err = store.CloseAccount(ctx, s.db, *fresh)
		if err == nil {
			_ = s.sessions.Logout(ctx, c)
		}
	} else {
		err = store.RenameAccount(ctx, s.db, s.secrets, *fresh, input.Username)
	}
	switch {
	case err == nil:
		c.JSON(http.StatusOK, gin.H{"account": u.PublicID})
	case errors.Is(err, store.ErrRenameFunds):
		c.AbortWithStatus(http.StatusPaymentRequired)
	case errors.Is(err, store.ErrRenameInput):
		c.AbortWithStatus(http.StatusBadRequest)
	case errors.Is(err, store.ErrLastAdmin), errors.Is(err, store.ErrClassOwner):
		c.AbortWithStatus(http.StatusLocked)
	default:
		c.AbortWithStatus(http.StatusConflict)
	}
}
