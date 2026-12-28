package web

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/net/websocket"

	"git.nite07.com/nite/engram/internal/api"
	"git.nite07.com/nite/engram/internal/auth"
	"git.nite07.com/nite/engram/internal/ielts"
	"git.nite07.com/nite/engram/internal/store"
)

// Keep complete user/assistant pairs when sliding the conversation window.
const tutorHistoryLimit = 20

type tutorFrame struct {
	Result struct {
		Approved bool `json:"approved"`
	} `json:"result"`
	ID     int    `json:"id"`
	Method string `json:"method"`
	Params struct {
		Token    string `json:"csrfToken"`
		ThreadID string `json:"threadId"`
		ModelID  string `json:"modelId"`
		Input    []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"input"`
	} `json:"params"`
}

func (s *Server) agentSocket(c *gin.Context) {
	user, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	session, ok := auth.CurrentSession(c)
	origin, err := url.Parse(c.GetHeader("Origin"))
	if !ok || err != nil || origin.User != nil || origin.Host == "" || !strings.EqualFold(origin.Host, c.Request.Host) ||
		(origin.Scheme != "https" && (origin.Scheme != "http" || s.secureCookies())) {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	if !s.modelBudget(c, user.ID) {
		return
	}
	handler := websocket.Handler(func(ws *websocket.Conn) {
		ws.MaxPayloadBytes = 64 << 10
		deadline := time.Now().Add(4 * time.Minute)
		if session.ExpiresAt.Before(deadline) {
			deadline = session.ExpiresAt
		}
		ctx, cancel := context.WithDeadline(c.Request.Context(), deadline)
		defer cancel()
		if ws.SetDeadline(time.Now().Add(time.Minute)) != nil {
			return
		}
		read := func() (tutorFrame, error) {
			var f tutorFrame
			err := websocket.JSON.Receive(ws, &f)
			return f, err
		}
		send := func(message gin.H) bool { return websocket.JSON.Send(ws, message) == nil }
		init, err := read()
		if err != nil || init.Method != "initialize" || init.ID != 1 || session.CSRFToken == "" || subtle.ConstantTimeCompare([]byte(init.Params.Token), []byte(session.CSRFToken)) != 1 {
			return
		}
		if !send(gin.H{"id": 1, "result": gin.H{"version": "2"}}) {
			return
		}
		initialized, err := read()
		if err != nil || initialized.Method != "initialized" {
			return
		}
		thread, err := read()
		if err != nil || thread.ID != 2 {
			return
		}
		id := uuid.NewString()
		var history []ielts.Message
		var rev uint64
		switch thread.Method {
		case "thread/start":
		case "thread/resume":
			id = thread.Params.ThreadID
			if _, err := uuid.Parse(id); err != nil {
				return
			}
			doc, err := store.LoadStudy(ctx, s.db, s.secrets, user.ID, "tutor:"+id)
			if err != nil || doc.Revision == 0 || json.Unmarshal(doc.Data, &history) != nil {
				return
			}
			rev = doc.Revision
		default:
			return
		}
		if !send(gin.H{"id": 2, "result": gin.H{"thread": gin.H{"id": id}}}) {
			return
		}
		f, err := read()
		if err != nil || f.ID != 3 || f.Method != "turn/start" || f.Params.ThreadID != id || len(f.Params.Input) != 1 {
			return
		}
		input := f.Params.Input[0]
		if input.Type != "text" || len(input.Text) > 12000 || strings.TrimSpace(input.Text) == "" {
			return
		}
		settings, _, err := s.readModels(ctx, user.ID)
		if err != nil {
			return
		}
		// A stale tab must never send a conversation to a different provider.
		model := settings.resolve(settings.Selected)
		if model.Endpoint == "" || (f.Params.ModelID != "" && f.Params.ModelID != settings.Selected) {
			send(gin.H{"id": 3, "error": gin.H{"code": -32001, "message": "Model selection unavailable"}})
			return
		}
		turn := uuid.NewString()
		if !send(gin.H{"id": 3, "result": gin.H{"turn": gin.H{"id": turn}}}) {
			return
		}
		// One reader handles both interruption and the optional education tool approval.
		approvals := make(chan bool, 1)
		var awaiting sync.Mutex
		pending := false
		go func() {
			defer cancel()
			for {
				reply, err := read()
				if err != nil || reply.Method != "" || reply.ID != 10 {
					return
				}
				awaiting.Lock()
				allowed := pending
				pending = false
				awaiting.Unlock()
				if !allowed {
					return
				}
				approvals <- reply.Result.Approved
			}
		}()
		if len(history) > tutorHistoryLimit {
			history = history[len(history)-tutorHistoryLimit:]
		}
		history = append(history, ielts.Message{Role: "user", Content: input.Text})
		track := s.measureModel(c, user.ID, "tutor", &model)
		itemID := uuid.NewString()
		stillActive := func() bool {
			active, err := store.NewSessionStore(s.db).ByID(ctx, session.ID)
			return err == nil && active.RevokedAt == nil && active.ExpiresAt.After(time.Now())
		}
		if !stillActive() {
			return
		}
		var delta func(string) error
		if os.Getenv("AIELTS_AGENT_STREAM") != "0" {
			// The initial handshake has a shorter deadline than an active generation.
			if err := ws.SetDeadline(deadline); err != nil {
				return
			}
			lastCheck := time.Now()
			delta = func(text string) error {
				if time.Since(lastCheck) > time.Second {
					if !stillActive() {
						return context.Canceled
					}
					lastCheck = time.Now()
				}
				if !send(gin.H{"method": "item/agentMessage/delta", "params": gin.H{"threadId": id, "turnId": turn, "itemId": itemID, "delta": text}}) {
					return context.Canceled
				}
				return nil
			}
		}
		proposal, err := model.Tutor(ctx, history, delta)
		if err != ielts.ErrUnavailable {
			track(err)
		}
		if err != nil || ctx.Err() != nil {
			return
		}
		answer := proposal.Answer
		if !stillActive() {
			return
		}
		if (proposal.Action == "study.save_note" || proposal.Action == "study.create_todo") && strings.TrimSpace(proposal.Text) != "" && len(proposal.Text) <= 2048 {
			awaiting.Lock()
			pending = true
			awaiting.Unlock()
			maxWait := time.Now().Add(3 * time.Minute)
			if session.ExpiresAt.Before(maxWait) {
				maxWait = session.ExpiresAt
			}
			if err := ws.SetDeadline(maxWait); err != nil {
				return
			}
			if !send(gin.H{"id": 10, "method": "item/approval/request", "params": gin.H{"action": proposal.Action, "summary": proposal.Text, "params": gin.H{"text": proposal.Text}}}) {
				return
			}
			select {
			case approved := <-approvals:
				if !stillActive() {
					return
				}
				if approved {
					path := "/notebook"
					if proposal.Action == "study.create_todo" {
						path = "/tasks"
					}
					if !send(gin.H{"method": "item/action", "params": gin.H{"threadId": id, "turnId": turn, "item": gin.H{"label": proposal.Text, "href": path}}}) {
						return
					}
				}
			case <-ctx.Done():
				return
			}
		}
		history = append(history, ielts.Message{Role: "assistant", Content: answer})
		data, err := json.Marshal(history)
		if err != nil {
			return
		}
		if err := store.SaveStudy(ctx, s.db, s.secrets, store.StudyValue{UserID: user.ID, Name: "tutor:" + id, Revision: rev, Data: data}); err != nil {
			return
		}
		if !send(gin.H{"method": "item/completed", "params": gin.H{"threadId": id, "turnId": turn, "item": gin.H{"type": "agentMessage", "id": itemID, "text": answer}}}) {
			return
		}
		send(gin.H{"method": "turn/completed", "params": gin.H{
			"threadId": id, "turn": gin.H{"id": turn, "status": "completed"},
			"context": gin.H{
				"messages": min(len(history), tutorHistoryLimit), "limit": tutorHistoryLimit,
				"totalTokens": *model.Tokens,
			},
		}})
	})
	handler.ServeHTTP(c.Writer, c.Request)
}
