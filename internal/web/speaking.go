package web

import (
	"errors"
	"io"

	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

// runWorkflow has already checked the session, CSRF token and model budget.
func (s *Server) transcribeSpeaking(c *gin.Context) {
	if c.GetHeader("X-Audio-Consent") != "transcribe" {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	clip, err := io.ReadAll(io.LimitReader(c.Request.Body, ielts.MaxSpeechBytes+1))
	if err != nil || len(clip) > ielts.MaxSpeechBytes {
		studyError(c, 413, api.CodeRequestTooLarge)
		return
	}
	text, err := ielts.Transcribe(c.Request.Context(), c.GetHeader("Content-Type"), clip)
	switch {
	case errors.Is(err, ielts.ErrInput):
		studyError(c, 400, api.CodeInvalidRequest)
	case errors.Is(err, ielts.ErrUnavailable):
		studyError(c, 503, api.CodeInternal)
	case err != nil:
		studyError(c, 502, api.CodeInternal)
	default:
		c.JSON(200, gin.H{"text": text})
	}
}
