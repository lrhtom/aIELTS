package web

import (
	"context"
	"errors"
	"net/http"
	"net/netip"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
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
	if admin && c.Request.Method == http.MethodGet && c.Query("inspect") != "" {
		s.inspectPlatform(c, u)
		return
	}
	if c.Request.Method == http.MethodPost {
		var cmd store.PlatformCommand
		if c.ShouldBindJSON(&cmd) != nil || admin == (cmd.Action == "feedback" || cmd.Action == "survey") {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		if cmd.Action == "probe" {
			model := ielts.ConfiguredModel()
			if model.Name == "" || model.Endpoint == "" || cmd.Key != "confirm-probe" {
				studyError(c, 400, api.CodeInvalidRequest)
				return
			}
			track := s.measureModel(c, u.ID, "admin.probe", &model)
			_, err := model.Complete(ctx, []ielts.Message{{Role: "user", Content: "Reply OK."}}, false)
			track(err)
			c.JSON(200, gin.H{"success": err == nil, "tokens": *model.Tokens, "at": time.Now().UnixMilli()})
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

func modelFailureCode(err error) string {
	var status ielts.ProviderStatus
	switch {
	case err == nil:
		return ""
	case errors.Is(err, context.Canceled):
		return "cancelled"
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, ielts.ErrPaperFormat):
		return "paper_format"
	case errors.Is(err, ielts.ErrNotSent):
		return "connection"
	case errors.As(err, &status):
		return "http_" + strconv.Itoa(int(status))
	case errors.Is(err, ielts.ErrUnknownDelivery):
		return "delivery_unknown"
	default:
		return "provider"
	}
}

func (s *Server) inspectPlatform(c *gin.Context, u *store.User) {
	ctx := c.Request.Context()
	var result any
	var err error
	switch c.Query("inspect") {
	case "address":
		result, err = store.PlatformAddress(ctx, s.db, u, c.Query("user"))
	case "insights":
		var from, to time.Time
		if raw := c.Query("from"); raw != "" {
			from, err = time.Parse(time.DateOnly, raw)
		}
		if raw := c.Query("to"); raw != "" && err == nil {
			to, err = time.Parse(time.DateOnly, raw)
			to = to.AddDate(0, 0, 1)
		}
		offset, e := strconv.Atoi(c.DefaultQuery("offset", "0"))
		if err != nil || e != nil {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		result, err = store.PlatformInsights(ctx, s.db, s.secrets, u, c.Query("user"), from, to, offset)
	case "routes":
		routes := []gin.H{}
		handlers := map[string]bool{}
		for _, route := range s.router.Routes() {
			if !strings.HasPrefix(route.Path, "/api/") {
				continue
			}
			handler := route.Handler[strings.LastIndex(route.Handler, "/")+1:]
			handlers[handler] = true
			routes = append(routes, gin.H{"method": route.Method, "path": route.Path, "handler": handler})
		}
		var modules int
		if info, ok := debug.ReadBuildInfo(); ok {
			modules = len(info.Deps)
		}
		result = gin.H{"routes": routes, "handlers": len(handlers), "modules": modules}
	case "health":
		cache, mail, model := "missing", "missing", "missing"
		if s.budget != nil {
			probe, cancel := context.WithTimeout(ctx, 2*time.Second)
			defer cancel()
			cache = "ok"
			if s.budget.Ping(probe).Err() != nil {
				cache = "failed"
			}
		}
		if s.mail != nil && s.mail.Configured() {
			mail = "untested"
		}
		config := ielts.ConfiguredModel()
		var last store.ModelUsage
		if config.Endpoint != "" && config.Name != "" {
			model = "untested"
			if e := s.db.WithContext(ctx).Select("created_at", "tokens", "success").Where("operation = ? AND model = ?", "admin.probe", config.Name).Order("created_at DESC").Limit(1).Find(&last).Error; e != nil {
				err = e
			}
			if !last.CreatedAt.IsZero() {
				model = "ok"
				if !last.Success {
					model = "failed"
				}
				if time.Since(last.CreatedAt) > 24*time.Hour {
					model = "stale"
				}
			}
		}
		result = gin.H{"cache": cache, "mail": mail, "model": model, "tokens": last.Tokens, "at": last.CreatedAt.UnixMilli()}
	default:
		err = store.ErrPlatformInput
	}
	switch {
	case errors.Is(err, store.ErrClassDenied):
		studyError(c, 403, api.CodeForbidden)
	case errors.Is(err, gorm.ErrRecordNotFound), errors.Is(err, store.ErrPlatformInput):
		studyError(c, 400, api.CodeInvalidRequest)
	case err != nil:
		studyError(c, 500, api.CodeInternal)
	default:
		c.JSON(200, result)
	}
}
