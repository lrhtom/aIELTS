package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

func TestWorkflowPaperRecovery(t *testing.T) {
	s, db, uid, cookies, csrf := newNotesServer(t)
	s.secrets = mustCodec(t)
	var calls atomic.Int32
	var second atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var body struct{ Messages []ielts.Message }
		var input ielts.WorkflowInput
		if json.NewDecoder(r.Body).Decode(&body) != nil || len(body.Messages) != 2 || json.Unmarshal([]byte(body.Messages[1].Content), &input) != nil {
			t.Error("bad input")
			return
		}
		position := int(input.Config["passageNum"].(float64))
		count := 13
		if position == 3 {
			count = 14
		}
		if position == 2 && second.Add(1) == 1 {
			count = 12
		}
		var questions []ielts.PaperQuestion
		for range count {
			questions = append(questions, ielts.PaperQuestion{Type: "short_answer", Prompt: "Why?", Answer: "Test", Explanation: "See A"})
		}
		data, _ := json.Marshal(map[string]any{"parts": []any{map[string]any{"title": fmt.Sprint(position), "paragraphs": []any{map[string]string{"key": "A", "text": "Test"}}, "questions": questions}}})
		fmt.Fprintf(w, `{"choices":[{"message":{"content":%q}}],"usage":{"total_tokens":20}}`, data)
	}))
	defer provider.Close()
	t.Setenv("AIELTS_MODEL_URL", provider.URL)
	t.Setenv("AIELTS_MODEL_NAME", "fixture")
	t.Setenv("AIELTS_MODEL_KEY", "")
	t.Setenv("AIELTS_LOCAL_AI", "1")
	owner := userPublicID(t, db, uid)
	post := func(suffix, slot, account string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/v1/workflows/generate"+suffix, strings.NewReader(`{"skill":"reading","mode":"paper","config":{"mode":"full","fullScope":"all"}}`))
		req.RemoteAddr = "127.0.0.1:1235"
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-CSRF-Token", csrf)
		req.Header.Set("X-Workflow-Owner", account)
		req.Header.Set("X-Workflow-Slot", slot)
		req.Header.Set("Prefer", "respond-async")
		for _, cookie := range cookies {
			req.AddCookie(cookie)
		}
		rec := httptest.NewRecorder()
		s.Handler().ServeHTTP(rec, req)
		return rec
	}
	recoverJob := func() *httptest.ResponseRecorder {
		for range 100 {
			rec := post("/lookup", "exam", owner)
			if rec.Code != 202 {
				return rec
			}
			time.Sleep(30 * time.Millisecond)
		}
		t.Fatal("pending for too long")
		return nil
	}
	if post("/lookup", "exam", owner).Code != 404 || post("/lookup", "exam", "other").Code != 403 || calls.Load() != 0 {
		t.Fatal("lookup submitted work or crossed account")
	}
	if post("", "exam", owner).Code != 202 {
		t.Fatal("submission")
	}
	first := recoverJob()
	if first.Code != 502 || first.Header().Get("X-Retry-Safe") != "true" || calls.Load() != 3 {
		t.Fatal(first.Code, calls.Load())
	}
	if post("", "exam", owner).Code != 202 {
		t.Fatal("retry")
	}
	final := recoverJob()
	if final.Code != 200 || calls.Load() != 4 || second.Load() != 2 {
		t.Fatal(final.Code, calls.Load())
	}
	if post("", "exam", owner).Code != 200 || calls.Load() != 4 {
		t.Fatal("billed twice")
	}
}

func TestTutorPlanReadProjection(t *testing.T) {
	raw := []byte(`{"plans":[{"name":"Target","dailyCount":3,"private":"secret","words":[{"id":"sensitive","word":"tide","meaning":"潮汐","fsrs":{"reps":2}}]}]}`)
	for _, full := range []bool{false, true} {
		rows, err := projectPlans(raw, full)
		if err != nil || len(rows) != 1 || strings.Contains(rows[0], "secret") || strings.Contains(rows[0], "sensitive") ||
			strings.Contains(rows[0], "tide") != full {
			t.Fatal(rows, err)
		}
	}
	if simpleExamOrder.MatchString("查看待办并生成一套模考") || !simpleExamOrder.MatchString("请帮我生成五套模考") {
		t.Fatal("mock shortcut swallowed a mixed order")
	}
}
