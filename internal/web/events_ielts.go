package web

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/store"
	"github.com/redis/go-redis/v9"
)

// The AI budget is shared across Workflow and Agent entry points. Fail closed
// if the configured limiter is unavailable. No prompts or keys go to Redis.
func (s *Server) modelBudget(c *gin.Context, uid uint64) bool {
	if os.Getenv("AIELTS_MODEL_URL") == "" && os.Getenv("AIELTS_AUDIO_URL") == "" && len(allowedEndpoints()) == 0 {
		return true
	}
	if s.budget == nil {
		if os.Getenv("AIELTS_LOCAL_AI") == "1" && (c.ClientIP() == "127.0.0.1" || c.ClientIP() == "::1") {
			return true
		}
		studyError(c, 503, api.CodeInternal)
		return false
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), time.Second)
	defer cancel()
	key := fmt.Sprintf("aielts:ai:%d:%d", uid, time.Now().Unix()/60)
	n, err := s.budget.Eval(ctx, "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n", []string{key}).Int()
	if err != nil {
		studyError(c, 503, api.CodeInternal)
		return false
	}
	if n > 30 {
		c.Header("Retry-After", "60")
		studyError(c, 429, api.CodeInvalidRequest)
		return false
	}
	return true
}

func limitClient() (*redis.Client, error) {
	endpoint := os.Getenv("AIELTS_REDIS_URL")
	if endpoint == "" {
		return nil, nil
	}
	opts, err := redis.ParseURL(endpoint)
	if err != nil {
		return nil, fmt.Errorf("invalid AI rate limiter URL")
	}
	opts.MaxRetries = -1
	opts.DialTimeout = time.Second
	opts.ReadTimeout = time.Second
	opts.WriteTimeout = time.Second
	return redis.NewClient(opts), nil
}

// Recheck the session and membership on every poll. Last-Event-ID is a cursor,
// never an authorization token. No student work is carried in this stream.
func (s *Server) classEvents(c *gin.Context) {
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	sess, ok := auth.CurrentSession(c)
	if !ok {
		studyError(c, 401, api.CodeUnauthorized)
		return
	}
	var cursor uint64
	if last := c.GetHeader("Last-Event-ID"); last != "" {
		n, err := strconv.ParseUint(last, 10, 64)
		if err != nil {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		cursor = n
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Type", "text/event-stream")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)
	ctx := c.Request.Context()
	ticks := time.NewTicker(time.Second)
	defer ticks.Stop()
	for i := 0; ; i++ {
		active, err := store.NewSessionStore(s.db).ByID(ctx, sess.ID)
		if err != nil || active.RevokedAt != nil || !active.ExpiresAt.After(time.Now()) {
			return
		}
		events, err := store.ReadEvents(ctx, s.db, u, cursor)
		if err != nil {
			return
		}
		for _, event := range events {
			data, err := json.Marshal(event)
			if err != nil {
				return
			}
			if _, err = fmt.Fprintf(c.Writer, "id: %d\nevent: classroom\ndata: %s\n\n", event.ID, data); err != nil {
				return
			}
			cursor = event.ID
		}
		if i%15 == 0 {
			if _, err := fmt.Fprint(c.Writer, ": connected\n\n"); err != nil {
				return
			}
		}
		c.Writer.Flush()
		select {
		case <-ctx.Done():
			return
		case <-ticks.C:
		}
	}
}
