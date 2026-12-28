package web

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"io"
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

type tutorFrame struct {
	Result struct {
		Approved   bool   `json:"approved"`
		TurnID     string `json:"turnId"`
		ThreadID   string `json:"threadId"`
		ApprovalID string `json:"approvalId"`
	} `json:"result"`
	ID     int    `json:"id"`
	Method string `json:"method"`
	Params struct {
		Token          string                                `json:"csrfToken"`
		ThreadID       string                                `json:"threadId"`
		ModelID        string                                `json:"modelId"`
		RequestID      string                                `json:"requestId"`
		TurnID         string                                `json:"turnId"`
		ClientInfo     struct{ Name, Title, Version string } `json:"clientInfo"`
		Sandbox        string                                `json:"sandbox"`
		ApprovalPolicy string                                `json:"approvalPolicy"`
		Input          []struct {
			Type     string     `json:"type"`
			Text     string     `json:"text"`
			Elements []struct{} `json:"text_elements"`
		} `json:"input"`
	} `json:"params"`
}

func (s *Server) agentSocket(c *gin.Context) {
	user, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	session, ok := auth.CurrentSession(c)
	walletTools, active, bound := s.bindTutor(c)
	origin, err := url.Parse(c.GetHeader("Origin"))
	if !ok || !bound || err != nil || origin.User != nil || origin.Host == "" || !strings.EqualFold(origin.Host, c.Request.Host) ||
		(origin.Scheme != "https" && (origin.Scheme != "http" || s.secureCookies())) {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	if !s.modelBudget(c, user.ID) {
		return
	}
	handler := websocket.Handler(func(ws *websocket.Conn) {
		// A browser can fragment a large JSON message across multiple frames.
		// Bound the entire inbound turn, including handshake and approval.
		decoder := json.NewDecoder(io.LimitReader(ws, 1<<20))
		decoder.DisallowUnknownFields()
		deadline := time.Now().Add(4 * time.Minute)
		if session.ExpiresAt.Before(deadline) {
			deadline = session.ExpiresAt
		}
		ctx, cancel := context.WithDeadline(c.Request.Context(), deadline)
		defer cancel()
		stillActive := func() bool { return active(ctx) }
		if ws.SetDeadline(time.Now().Add(time.Minute)) != nil {
			return
		}
		read := func() (tutorFrame, error) {
			var f tutorFrame
			err := decoder.Decode(&f)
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
		if err != nil || thread.ID != 2 || !stillActive() {
			return
		}
		id := uuid.NewString()
		var window ielts.TutorWindow
		var rev uint64
		switch thread.Method {
		case "thread/start":
		case "thread/resume":
			id = thread.Params.ThreadID
			if parsed, err := uuid.Parse(id); err != nil || parsed.String() != id {
				return
			}
			doc, err := store.LoadStudy(ctx, s.db, s.secrets, user.ID, "tutor:"+id)
			if err != nil || doc.Revision == 0 || window.Load(doc.Data) != nil {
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
		if input.Type != "text" || len(input.Elements) != 0 || strings.TrimSpace(input.Text) == "" || !stillActive() {
			return
		}
		if len(input.Text) > ielts.TutorInputBytes {
			send(gin.H{"id": 3, "error": gin.H{"code": -32002, "message": "Tutor input too long"}})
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
		promptTokens, err := window.Prepare(model.Name, input.Text)
		if err != nil {
			send(gin.H{"id": 3, "error": gin.H{"code": -32002, "message": "Tutor input too long"}})
			return
		}
		settle, err := s.reserveTutor(ctx, c, f.Params.RequestID, promptTokens)
		if err != nil {
			s.logger.Warn("tutor request rejected", "user_id", user.ID)
			send(gin.H{"id": 3, "error": gin.H{"code": -32003, "message": "Tutor request not authorized"}})
			return
		}
		turn := uuid.NewString()
		approvalID := uuid.NewString()
		if !send(gin.H{"id": 3, "result": gin.H{"turn": gin.H{"id": turn, "promptTokens": promptTokens}}}) {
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
				if err != nil || reply.Method != "" || reply.ID != 10 || reply.Result.ThreadID != id || reply.Result.TurnID != turn || reply.Result.ApprovalID != approvalID {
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
		track := s.measureModel(c, user.ID, "tutor", &model)
		itemID := uuid.NewString()
		if !stillActive() {
			return
		}
		var delta func(string) error
		if err := ws.SetDeadline(deadline); err != nil {
			return
		}
		if os.Getenv("AIELTS_AGENT_STREAM") != "0" {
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
		proposal, err := model.Tutor(ctx, window.Messages, delta)
		settle(*model.Tokens)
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
		var card *tutorWalletCard
		switch proposal.Action {
		case "":
		case ielts.TutorBalance, ielts.TutorTransactions:
			card, err = walletTools.run(ctx, proposal.Action)
			if err != nil || !stillActive() {
				return
			}
			s.logger.Info("private tutor query", "user_id", user.ID, "turn", turn, "tool", proposal.Action)
		case ielts.TutorSaveNote, ielts.TutorCreateTodo:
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
			if !send(gin.H{"id": 10, "method": "item/approval/request", "params": gin.H{"threadId": id, "turnId": turn, "approvalId": approvalID, "action": proposal.Action, "summary": proposal.Text, "params": gin.H{"text": proposal.Text}}}) {
				return
			}
			select {
			case approved := <-approvals:
				if !stillActive() {
					return
				}
				s.logger.Info("tutor proposal decision", "user_id", user.ID, "turn", turn, "tool", proposal.Action, "approved", approved)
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
		default:
			return
		}
		usedTokens := window.Finish(answer, promptTokens, *model.Tokens)
		data, err := json.Marshal(window)
		if err != nil {
			return
		}
		if err := store.SaveStudy(ctx, s.db, s.secrets, store.StudyValue{UserID: user.ID, Name: "tutor:" + id, Revision: rev, Data: data}); err != nil {
			return
		}
		if !stillActive() || !send(gin.H{"method": "item/completed", "params": gin.H{"threadId": id, "turnId": turn, "item": gin.H{"type": "agentMessage", "id": itemID, "text": answer}}}) {
			return
		}
		send(gin.H{"method": "turn/completed", "params": gin.H{
			"threadId": id, "turn": gin.H{"id": turn, "status": "completed"},
			"privateWallet": card,
			"context": gin.H{
				"messages": len(window.Messages), "limit": ielts.TutorContextLimit,
				"totalTokens": usedTokens, "estimated": window.Reported == 0, "truncated": proposal.Truncated,
			},
		}})
	})
	handler.ServeHTTP(c.Writer, c.Request)
}
