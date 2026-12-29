package web

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func (s *Server) writingHistory(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	user, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	fail := func(status int, code string) {
		c.AbortWithStatusJSON(status, gin.H{"error": gin.H{"code": code, "message": api.ErrorMessage(ctx, code)}})
	}
	var id uint64
	if value := c.Param("id"); value != "" {
		parsed, err := strconv.ParseUint(value, 10, 64)
		if err != nil || parsed == 0 {
			fail(http.StatusBadRequest, api.CodeInvalidRequest)
			return
		}
		id = parsed
	}
	if c.FullPath() == "/api/v1/practice/history" || c.FullPath() == "/api/v1/practice/history/:id" {
		records, err := store.LoadLegacyQuestions(ctx, s.db, s.secrets, user.ID, id)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			fail(404, api.CodeNotFound)
			return
		}
		if err != nil {
			fail(500, api.CodeInternal)
			return
		}
		if id > 0 {
			c.JSON(200, records[0])
		} else {
			c.JSON(200, gin.H{"records": records})
		}
		return
	}
	records, err := store.LoadLegacyWriting(ctx, s.db, s.secrets, user.ID, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		fail(http.StatusNotFound, api.CodeNotFound)
		return
	}
	if err != nil {
		s.logger.Error("read historical writing failed", "error", err)
		fail(http.StatusInternalServerError, api.CodeInternal)
		return
	}
	if id != 0 {
		c.JSON(http.StatusOK, records[0])
		return
	}
	c.JSON(http.StatusOK, gin.H{"records": records})
}
