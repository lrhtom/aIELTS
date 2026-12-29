package web

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestSpeakingRequiresConsentAndAudio(t *testing.T) {
	for _, consent := range []string{"", "transcribe"} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/api/v1/workflows/transcribe", strings.NewReader("not a recording"))
		c.Request.Header.Set("Content-Type", "audio/webm")
		c.Request.Header.Set("X-Audio-Consent", consent)
		new(Server).transcribeSpeaking(c)
		if w.Code != 400 {
			t.Fatalf("request accepted: %d", w.Code)
		}
	}
}
