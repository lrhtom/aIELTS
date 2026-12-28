package web

import (
	"fmt"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func TestIELTSRedis(t *testing.T) {
	endpoint := os.Getenv("TEST_REDIS_URL")
	if endpoint == "" {
		t.Skip("requires a dedicated Redis")
	}
	t.Setenv("AIELTS_REDIS_URL", endpoint)
	t.Setenv("AIELTS_MODEL_NAME", "test")
	t.Setenv("AIELTS_MODEL_URL", "http://localhost:12345")
	client, err := limitClient()
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	s := Server{budget: client}
	id := uint64(time.Now().UnixNano())
	if time.Now().Second() == 59 {
		time.Sleep(time.Second)
	}
	for i := range 31 {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest("POST", "/api/v1/workflows/generate", nil)
		if s.modelBudget(c, id) != (i < 30) || i == 30 && rec.Code != 429 {
			t.Fatalf("unexpected decision %d %d", i, rec.Code)
		}
	}
	key := fmt.Sprintf("aielts:ai:%d:%d", id, time.Now().Unix()/60)
	ttl, err := client.TTL(t.Context(), key).Result()
	if err != nil || ttl <= 0 || ttl > 120*time.Second {
		t.Fatal("missing rate limit expiry")
	}
}
