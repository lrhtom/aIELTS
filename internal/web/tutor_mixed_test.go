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

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/store"
	"golang.org/x/net/websocket"
)

// Exercise the real authentication, websocket, SDK, SQL transaction and
// receipt path against a local provider. No external requests or real funds.
func TestTutorMixedSocket(t *testing.T) {
	s, db, uid, cookies, csrf := newNotesServer(t)
	s.secrets = mustCodec(t)
	var decisions, paid atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		var body struct {
			Tools    []any
			Messages []struct {
				Role, Content string
				ID            string `json:"tool_call_id"`
			}
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil {
			t.Error("bad request")
			return
		}
		if len(body.Tools) == 0 && len(body.Messages) == 2 {
			paid.Add(1)
			fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"prompt\":\"Describe a city.\"}"}}],"usage":{"total_tokens":90}}`)
			return
		}
		if decisions.Add(1) == 1 {
			var calls []any
			for i, op := range []struct{ group, name, text string }{
				{"study_read", "get_todos", ""},
				{"study_edit", "create_todo", "Read today"},
				{"study_read", "get_todos", ""},
				{"practice", "generate_practice", "speaking\ncities"},
				{"practice", "generate_practice", "speaking\nwork"},
			} {
				args, _ := json.Marshal(map[string]string{"operation": op.name, "text": op.text})
				calls = append(calls, map[string]any{"id": fmt.Sprint("id", i), "type": "function", "function": map[string]any{"name": op.group, "arguments": string(args)}})
			}
			raw, _ := json.Marshal(calls)
			fmt.Fprintf(w, `{"choices":[{"finish_reason":"tool_calls","message":{"role":"assistant","tool_calls":%s}}],"usage":{"total_tokens":80}}`, raw)
			return
		}
		if len(body.Messages) < 8 {
			t.Errorf("missing observations: %d", len(body.Messages))
			return
		}
		seen := 0
		for _, message := range body.Messages {
			if message.Role != "tool" {
				continue
			}
			if message.ID != fmt.Sprint("id", seen) || (seen == 0 && strings.Contains(message.Content, "Read today")) ||
				(seen == 2 && !strings.Contains(message.Content, "Read today")) || seen == 4 && !strings.Contains(message.Content, "declined") {
				t.Errorf("incorrect observation %d %s", seen, message.Content)
			}
			seen++
		}
		if seen != 5 {
			t.Errorf("got %d observations", seen)
		}
		fmt.Fprint(w, `{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"Done"}}],"usage":{"total_tokens":100}}`)
	}))
	defer provider.Close()
	t.Setenv("AIELTS_LOCAL_AI", "1")
	t.Setenv("AIELTS_AGENT_STREAM", "0")
	t.Setenv("AIELTS_MODEL_URL", provider.URL)
	t.Setenv("AIELTS_MODEL_NAME", "fixture")
	t.Setenv("AIELTS_MODEL_KEY", "")
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "1000000")
	server := httptest.NewServer(s.Handler())
	defer server.Close()
	cfg, err := websocket.NewConfig("ws"+strings.TrimPrefix(server.URL, "http")+"/api/v1/agent/ws", server.URL)
	if err != nil {
		t.Fatal(err)
	}
	var values []string
	for _, cookie := range cookies {
		values = append(values, cookie.Name+"="+cookie.Value)
	}
	cfg.Header.Set("Cookie", strings.Join(values, "; "))
	conn, err := websocket.DialConfig(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err = conn.SetDeadline(time.Now().Add(12 * time.Second)); err != nil {
		t.Fatal(err)
	}
	type frame = map[string]any
	send := func(data frame) {
		t.Helper()
		if e := websocket.JSON.Send(conn, data); e != nil {
			t.Fatal(e)
		}
	}
	read := func() frame {
		t.Helper()
		var msg frame
		if e := websocket.JSON.Receive(conn, &msg); e != nil {
			t.Fatal(e)
		}
		if msg["error"] != nil {
			t.Fatal(msg)
		}
		return msg
	}
	send(frame{"id": 1, "method": "initialize", "params": frame{"csrfToken": csrf, "clientInfo": frame{"name": "aielts", "version": "3.1.0"}}})
	read()
	send(frame{"method": "initialized", "params": frame{}})
	send(frame{"id": 2, "method": "thread/start", "params": frame{}})
	thread := read()["result"].(frame)["thread"].(frame)["id"]
	send(frame{"id": 3, "method": "turn/start", "params": frame{"threadId": thread, "requestId": uuid.NewString(), "modelId": "official", "input": []any{frame{"type": "text", "text": "Check tasks, add Read today and generate exercises."}}}})
	turn := read()["result"].(frame)["turn"].(frame)["id"]
	approvals, effects := 0, 0
	var last any
	for {
		msg := read()
		p := msg["params"].(frame)
		if msg["method"] == "turn/completed" {
			break
		}
		proof := frame{"threadId": thread, "turnId": turn, "approvalId": p["approvalId"]}
		switch msg["method"] {
		case "item/approval/request":
			approvals++
			if p["approvalId"] == last {
				t.Fatal("reused approval")
			}
			last = p["approvalId"]
			proof["approved"] = approvals != 3
			send(frame{"id": 10, "result": proof})
		case "item/effect/request":
			effects++
			if p["approvalId"] != last || p["database"] != (effects == 1) {
				t.Fatal("wrong permission binding")
			}
			proof["effectId"], proof["applied"] = p["effectId"], true
			send(frame{"id": 12, "result": proof})
		case "item/completed":
			if p["item"].(frame)["text"] != "Done" {
				t.Fatal("no final answer", p)
			}
		}
	}
	if approvals != 3 || effects != 2 || paid.Load() != 1 || decisions.Load() != 2 {
		t.Fatal(approvals, effects, paid.Load(), decisions.Load())
	}
	doc, e := store.LoadStudy(t.Context(), db, s.secrets, uid, "learning")
	if e != nil || doc.Revision != 1 || !strings.Contains(string(doc.Data), "Read today") {
		t.Fatal("missing edit", e)
	}
	history, e := store.LoadStudy(t.Context(), db, s.secrets, uid, "tutor:"+thread.(string))
	if e != nil || strings.Contains(string(history.Data), "tool_call") || strings.Contains(string(history.Data), "Describe a city") {
		t.Fatal("tool data in history")
	}
}
