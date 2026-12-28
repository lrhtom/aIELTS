package web

import (
	"errors"
	"net/http"
	"net/netip"
	"strings"

	"git.nite07.com/nite/engram/internal/api"
	"git.nite07.com/nite/engram/internal/ielts"
	"git.nite07.com/nite/engram/internal/store"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func (s *Server) prompts(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	var cmd *store.PromptAction
	if c.Request.Method == http.MethodPost {
		cmd = new(store.PromptAction)
		if c.ShouldBindJSON(cmd) != nil {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
	}
	posts, err := store.Community(c.Request.Context(), s.db, u, cmd)
	switch {
	case errors.Is(err, store.ErrClassDenied), errors.Is(err, gorm.ErrRecordNotFound):
		studyError(c, 403, api.CodeForbidden)
	case errors.Is(err, store.ErrPlatformInput):
		studyError(c, 400, api.CodeInvalidRequest)
	case err != nil:
		studyError(c, 500, api.CodeInternal)
	default:
		c.JSON(200, gin.H{"prompts": posts})
	}
}

func (s *Server) platform(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	admin := c.FullPath() == "/api/v1/platform"
	if admin && u.Role != store.RoleAdmin {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	ctx := c.Request.Context()
	if c.Request.Method == http.MethodPost {
		var cmd store.PlatformCommand
		if c.ShouldBindJSON(&cmd) != nil || admin == (cmd.Action == "feedback" || cmd.Action == "survey") {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		client, _ := netip.ParseAddr(c.ClientIP())
		target, _ := netip.ParseAddr(strings.TrimSpace(cmd.IP))
		if cmd.Action == "ban" && target.Unmap() == client.Unmap() {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		err := store.ChangePlatform(ctx, s.db, s.secrets, u, cmd)
		switch {
		case errors.Is(err, store.ErrClassDenied):
			studyError(c, 403, api.CodeForbidden)
			return
		case errors.Is(err, store.ErrPlatformInput), errors.Is(err, gorm.ErrRecordNotFound):
			studyError(c, 400, api.CodeInvalidRequest)
			return
		case errors.Is(err, store.ErrVersionConflict):
			studyError(c, 409, api.CodeConflict)
			return
		case err != nil:
			studyError(c, 500, api.CodeInternal)
			return
		}
	}
	result, err := store.ReadPlatform(ctx, s.db, s.secrets, u, admin)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	if admin {
		model := ielts.ConfiguredModel()
		result.ModelConfigured = model.Endpoint != "" && model.Name != ""
	}
	c.JSON(200, result)
}

func (s *Server) enforceIPBan(c *gin.Context) {
	addr, err := netip.ParseAddr(c.ClientIP())
	if err != nil || addr.IsLoopback() || s.db == nil || s.sessions == nil {
		return
	}
	var count int64
	if err := s.db.WithContext(c.Request.Context()).Model(&store.IPBan{}).Where("ip = ?", addr.Unmap().String()).Count(&count).Error; err != nil {
		studyError(c, 503, api.CodeInternal)
		return
	}
	if count > 0 {
		studyError(c, 403, api.CodeForbidden)
	}
}
