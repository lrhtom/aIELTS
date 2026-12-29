package web

import (
	"net/http"
	"path/filepath"

	"github.com/gin-gonic/gin"
)

// speechAsset serves fixed inference assets. The endpoint accepts no audio.
func (s *Server) speechAsset(c *gin.Context) {
	if _, ok := s.profileSessionOnly(c); !ok {
		return
	}
	name := c.Param("file")
	switch name {
	case "hubert.onnx", "cmudict.dict", "LICENSE.dict":
		c.Header("Cache-Control", "private, max-age=86400")
		c.File(filepath.Join("data", "speech", name))
	default:
		c.Status(http.StatusNotFound)
	}
}
