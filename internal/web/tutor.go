package web

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"golang.org/x/net/websocket"
	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

type tutorFrame struct {
	Result struct {
		EffectID   string     `json:"effectId"`
		Applied    bool       `json:"applied"`
		ReadID     string     `json:"readId"`
		Data       *tutorRows `json:"data"`
		Approved   bool       `json:"approved"`
		TurnID     string     `json:"turnId"`
		ThreadID   string     `json:"threadId"`
		ApprovalID string     `json:"approvalId"`
	} `json:"result"`
	ID     int    `json:"id"`
	Method string `json:"method"`
	Params struct {
		Token          string                                `json:"csrfToken"`
		ThreadID       string                                `json:"threadId"`
		ModelRevision  *uint64                               `json:"modelRevision"`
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
	readTools, active, bound := s.bindTutor(c)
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
		deadline := time.Now().Add(2 * time.Hour)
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
		if !send(gin.H{"id": 1, "result": gin.H{"version": "3"}}) {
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
			s.restoreTaskAnswers(ctx, user.ID, id, &window)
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
		// Newly created threads have server-issued UUIDs and cannot be resumed
		// until their first turn is stored. Existing threads need a shared lease.
		release := func() {}
		if rev != 0 {
			release, err = s.holdTutorThread(ctx, user.ID, id, cancel)
			if err == nil {
				defer release()
				err = s.checkTutorThread(ctx, user.ID, id, rev)
			}
			if err != nil {
				if errors.Is(err, errTutorThreadBusy) {
					send(gin.H{"id": 3, "error": gin.H{"code": -32005, "message": "Conversation busy"}})
				}
				return
			}
		}
		if init.Params.ClientInfo.Name == "aielts" && init.Params.ClientInfo.Version != "3.1.0" {
			// Old tabs cannot acknowledge individual operations. Show a refresh notice before
			// sending anything to a provider, even if the old tab cannot parse new errors.
			if rev == 0 {
				// Keep the thread resumable after an old client stores its new remote ID.
				if err := store.SaveStudy(ctx, s.db, s.secrets, store.StudyValue{UserID: user.ID, Name: "tutor:" + id, Data: []byte("[]")}); err != nil {
					return
				}
			}
			turn := uuid.NewString()
			send(gin.H{"id": 3, "result": gin.H{"turn": gin.H{"id": turn}}})
			send(gin.H{"method": "item/completed", "params": gin.H{"threadId": id, "turnId": turn, "item": gin.H{"type": "agentMessage", "id": uuid.NewString(), "text": "小 A 老师已更新，请刷新页面后重新发送问题。 / Please refresh the page and resend your question."}}})
			send(gin.H{"method": "turn/completed", "params": gin.H{"threadId": id, "turn": gin.H{"id": turn, "status": "completed"}}})
			return
		}
		settings, modelConfig, err := s.readModels(ctx, user.ID)
		if err != nil {
			return
		}
		// A stale tab must never send a conversation to a different provider.
		model := settings.resolve(settings.Selected)
		if model.Endpoint == "" || (f.Params.ModelRevision != nil && *f.Params.ModelRevision != modelConfig.Revision) || (f.Params.ModelID != "" && f.Params.ModelID != settings.Selected) {
			send(gin.H{"id": 3, "error": gin.H{"code": -32001, "message": "Model selection unavailable"}})
			return
		}
		previousCompacted := window.Compacted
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
		if !send(gin.H{"id": 3, "result": gin.H{"turn": gin.H{"id": turn, "promptTokens": promptTokens}}}) {
			return
		}
		// A single receiver observes disconnects and interruption even while a
		// provider is running. Every response is bound to a fresh challenge.
		responses := make(chan tutorFrame)
		go func() {
			defer cancel()
			for {
				response, e := read()
				if e != nil || response.Method != "" || (response.ID != 10 && response.ID != 11 && response.ID != 12) || response.Result.ThreadID != id || response.Result.TurnID != turn {
					return
				}
				select {
				case responses <- response:
				case <-ctx.Done():
					return
				}
			}
		}()
		// Only stable presentation categories cross this channel, never a tool
		// name, arguments, retrieved data or an internal failure message.
		activity := func(phase, subject string) bool {
			if phase == "" {
				return true
			}
			return send(gin.H{"method": "item/activity", "params": gin.H{
				"threadId": id, "turnId": turn, "phase": phase, "subject": subject,
			}})
		}
		if window.Compacted > previousCompacted {
			activity("organizing", "chats")
		}
		var operation ielts.TutorReply
		report := func(proposal ielts.TutorReply) bool {
			operation = proposal
			return activity(tutorActivity(proposal), tutorSubject(proposal))
		}
		attempts := tutorAttempts{active: stillActive, wait: tutorBackoff, retrying: func(n int) bool {
			return send(gin.H{"method": "item/activity", "params": gin.H{
				"threadId": id, "turnId": turn, "phase": "retrying", "subject": tutorSubject(operation), "retry": n,
			}})
		}}
		mockSets := requestedMockSets(input.Text)
		var approvedID string
		approve := func(proposal ielts.TutorReply) (bool, error) {
			if !stillActive() {
				return false, context.Canceled
			}
			approvedID = ""
			if proposal.Operation == "generate_paper" && proposal.Text == "mock" {
				proposal = mockProposal(max(1, mockSets))
			}
			action := proposal.ApprovalAction()
			challenge := uuid.NewString()
			if !send(gin.H{"id": 10, "method": "item/approval/request", "params": gin.H{"threadId": id, "turnId": turn, "approvalId": challenge, "action": action, "afterRead": attempts.count > 0, "summary": proposal.Text, "params": gin.H{"text": proposal.Text}}}) {
				return false, context.Canceled
			}
			select {
			case reply := <-responses:
				if reply.ID != 10 || reply.Result.ApprovalID != challenge || reply.Result.Data != nil || reply.Result.ReadID != "" || reply.Result.EffectID != "" || reply.Result.Applied || !stillActive() {
					return false, errTutorDenied
				}
				s.logger.Info("tutor proposal decision", "user_id", user.ID, "turn", turn, "tool", proposal.Action, "approved", reply.Result.Approved)
				if reply.Result.Approved {
					approvedID = challenge
				}
				return reply.Result.Approved, nil
			case <-ctx.Done():
				return false, ctx.Err()
			}
		}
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
		dbTools := tutorDatabase{server: s, owner: user.ID, thread: id, request: f.Params.RequestID, active: stillActive}
		agent := tutorAgent{attempts: &attempts, approve: approve, fit: window.FitTrace}
		agent.lookup = func(proposal ielts.TutorReply) (result any, failure error) {
			defer func() {
				if failure != nil && ctx.Err() == nil {
					activity("failed", tutorSubject(proposal))
				}
			}()
			if !report(proposal) {
				return nil, context.Canceled
			}
			switch proposal.Action {
			case ielts.TutorBalance, ielts.TutorTransactions:
				if !walletRequested(input.Text, proposal.Action) {
					return nil, errTutorDenied
				}
				return readTools.run(ctx, proposal.Action)
			case ielts.TutorDue, ielts.TutorEvidence:
				return readTools.studyReport(ctx, proposal.Action)
			case ielts.TutorSearch:
				return tutorWebSearch(ctx, proposal.Text)
			}
			if learningQueries[proposal.Operation] != nil {
				return dbTools.query(ctx, proposal, fullPlanRequest.MatchString(input.Text))
			}
			if !proposal.LocalRead() {
				return nil, errTutorDenied
			}
			challenge := uuid.NewString()
			if !send(gin.H{"id": 11, "method": "item/read/request", "params": gin.H{"threadId": id, "turnId": turn, "readId": challenge, "operation": proposal.Operation, "text": proposal.Text}}) {
				return nil, context.Canceled
			}
			select {
			case response := <-responses:
				result := response.Result
				if response.ID != 11 || result.ReadID != challenge || result.Applied || result.EffectID != "" || result.ApprovalID != "" || result.Approved || result.Data == nil || !result.Data.validFor(proposal.Operation) || !stillActive() {
					return nil, errTutorDenied
				}
				return *result.Data, nil
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		// Persist learning changes before reporting success. Workflow results
		// use the site's normal validated material parser and sync acknowledgement.
		var background *store.TutorMailbox
		agent.apply = func(step ielts.TutorReply) (status string, failure error) {
			defer func() {
				if failure != nil && ctx.Err() == nil {
					activity("failed", tutorSubject(step))
				}
			}()
			if !stillActive() || approvedID == "" {
				return "", errTutorDenied
			}
			proof := approvedID
			approvedID = ""
			op := strings.TrimPrefix(step.ApprovalAction(), "study.")
			operation = step
			if op == "generate_paper" && step.Text == "mock" {
				if background != nil || !activity("planning", "mock") {
					return "", errTutorDenied
				}
				var answer string
				background, answer = s.planBackground(ctx, user.ID, session.ID, id, turn, input.Text, settings.Selected, model)
				if background == nil {
					return "", errTutorBusy
				}
				setupMockSets(background, max(1, mockSets))
				return answer, nil
			}
			var result gin.H
			database := false
			switch {
			case step.Action == ielts.TutorWorkflow:
				progress := func(phase string) bool { return activity(phase, tutorSubject(step)) }
				if !progress("checking") {
					return "", context.Canceled
				}
				result, failure = s.tutorWorkflow(ctx, c, model, step, &attempts, progress)
				if failure != nil {
					return "", failure
				}
			case op == "create_mock_exam":
				if !report(step) {
					return "", context.Canceled
				}
			default:
				if !report(step) {
					return "", context.Canceled
				}
				if e := attempts.retry(ctx, func() error { return dbTools.apply(ctx, step) }); e != nil {
					return "", e
				}
				database = true
			}
			challenge := uuid.NewString()
			if !stillActive() || !send(gin.H{"id": 12, "method": "item/effect/request", "params": gin.H{
				"threadId": id, "turnId": turn, "approvalId": proof, "effectId": challenge,
				"operation": op, "text": step.Text, "database": database, "result": result,
			}}) {
				return "", context.Canceled
			}
			select {
			case response := <-responses:
				r := response.Result
				if response.ID != 12 || r.ApprovalID != proof || r.EffectID != challenge || r.ReadID != "" || r.Data != nil || r.Approved || !stillActive() {
					return "", errTutorDenied
				}
				if !r.Applied {
					if database {
						return "已写入，等待页面同步。 / Saved, refresh pending.", nil
					}
					return "", errTutorSync
				}
				if result != nil {
					return "已生成并保存。 / Result saved.", nil
				}
				return "已保存。 / Saved.", nil
			case <-ctx.Done():
				return "", ctx.Err()
			}
		}
		first := true
		agent.decide = func(trace ielts.TutorTrace, prompt int) (ielts.TutorReply, error) {
			if first && mockSets > 0 && simpleExamOrder.MatchString(strings.TrimSpace(input.Text)) {
				// A bounded batch needs a single learner approval, not competing
				// paid tool proposals. No provider call is needed to build the preview.
				first = false
				settle(1)
				model.Tokens = new(int64)
				return mockProposal(mockSets), nil
			}
			operation = ielts.TutorReply{}
			requestID := c.Writer.Header().Get("X-Request-ID")
			if !first {
				current, _, e := s.readModels(ctx, user.ID)
				if e != nil {
					return ielts.TutorReply{}, errTutorDenied
				}
				live := current.resolve(current.Selected)
				if current.Selected != settings.Selected || live.Name != model.Name || live.Endpoint != model.Endpoint || live.Key != model.Key {
					return ielts.TutorReply{}, errTutorDenied
				}
				requestID = uuid.NewString()
				settle, e = s.reserveTutor(ctx, c, requestID, prompt)
				if e != nil {
					return ielts.TutorReply{}, errTutorQuota
				}
				if !send(gin.H{"method": "item/agentMessage/reset", "params": gin.H{"threadId": id, "turnId": turn, "itemId": itemID, "promptTokens": prompt}}) {
					return ielts.TutorReply{}, context.Canceled
				}
			}
			first = false
			track := s.measureRequest(c, requestID, user.ID, "tutor", &model)
			step, e := model.TutorStep(ctx, window.PromptMessages(), trace, delta)
			settleTutorUsage(settle, *model.Tokens, e)
			if e != ielts.ErrUnavailable {
				track(e)
			}
			return step, e
		}
		proposal, promptTokens, err := agent.run(ctx, promptTokens)
		if ctx.Err() != nil || !stillActive() {
			return
		}
		if err != nil {
			reason := attempts.message(err)
			send(gin.H{"id": 3, "error": gin.H{"code": -32004, "message": reason}})
			return
		}
		answer := proposal.Answer
		var panel gin.H
		if background != nil {
			panel = gin.H{"operation": "long_task", "text": turn}
			if attempts.count > 1 && strings.TrimSpace(answer) != "" && answer != queuedReply {
				panel["preface"] = answer
			}
			answer = queuedReply
			proposal.Action = ""
		}
		switch proposal.Action {
		case "", ielts.TutorPanel:
			if !report(proposal) {
				return
			}
			if proposal.Action == "" {
				break
			}
			if proposal.Operation == "long_task" {
				if attempts.count != 0 || len(proposal.Related) != 0 {
					activity("failed", tutorSubject(proposal))
					answer = "请直接告诉我完整的学习目标。 / Please provide the complete study goal."
					break
				}
				background, answer = s.planBackground(ctx, user.ID, session.ID, id, turn, input.Text, settings.Selected, model)
				if background != nil {
					panel = gin.H{"operation": "long_task", "text": turn}
				} else if !activity("failed", tutorSubject(proposal)) {
					return
				}
				break
			}
			panel = gin.H{"operation": proposal.Operation, "text": proposal.Text}
		case ielts.TutorApproval:
			if proposal.Operation != mockOperation || mockSets == 0 {
				return
			}
			approved, e := approve(proposal)
			if e != nil {
				return
			}
			if !approved {
				panel = gin.H{"operation": "declined"}
				answer = "[Cancelled]"
			} else if mockSets > 0 && proposal.Operation == mockOperation {
				if !activity("planning", "mock") {
					return
				}
				background, answer = s.planBackground(ctx, user.ID, session.ID, id, turn, input.Text, settings.Selected, model)
				if background != nil {
					setupMockSets(background, mockSets)
					panel = gin.H{"operation": "long_task", "text": turn}
				} else if !activity("failed", "mock") {
					return
				}
			}
		default:
			return
		}
		if !stillActive() || ctx.Err() != nil {
			return
		}
		storedAnswer := answer
		if preface, ok := panel["preface"].(string); ok {
			storedAnswer = preface + "\n\n" + queuedReply
		}
		usedTokens := window.Finish(storedAnswer, promptTokens, *model.Tokens)
		data, err := json.Marshal(window)
		if err != nil {
			return
		}
		persist := func(tx *gorm.DB) error {
			if err := store.SaveStudy(ctx, tx, s.secrets, store.StudyValue{UserID: user.ID, Name: "tutor:" + id, Revision: rev, Data: data}); err != nil {
				return err
			}
			if background != nil {
				return store.WriteTutorMailbox(ctx, tx, s.secrets, background, background.Current.Updated)
			}
			return nil
		}
		if background != nil {
			err = s.db.WithContext(ctx).Transaction(persist)
		} else {
			err = persist(s.db)
		}
		if err != nil {
			return
		}
		if !stillActive() || !send(gin.H{"method": "item/completed", "params": gin.H{"threadId": id, "turnId": turn, "item": gin.H{"type": "agentMessage", "id": itemID, "text": answer}}}) {
			return
		}
		release()
		send(gin.H{"method": "turn/completed", "params": gin.H{
			"threadId": id, "turn": gin.H{"id": turn, "status": "completed"},
			"panel": panel,
			"context": gin.H{
				"messages": len(window.Messages), "compacted": window.Compacted, "limit": ielts.TutorContextLimit,
				"totalTokens": usedTokens, "estimated": window.Reported == 0, "truncated": proposal.Truncated,
			},
		}})
	})
	handler.ServeHTTP(c.Writer, c.Request)
}
