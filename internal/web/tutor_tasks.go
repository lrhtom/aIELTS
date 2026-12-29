package web

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

type taskCommand struct {
	ModelRevision              *uint64
	Account, ID, Action, Model string
	Revision                   uint64
}

func tokenBinding(model ielts.Model) string {
	fingerprint := sha256.Sum256([]byte(model.Key))
	return hex.EncodeToString(fingerprint[:])
}

func (s *Server) tutorTasks(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	user, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	session, ok := auth.CurrentSession(c)
	if !ok || session.UserID != user.ID {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	ctx := c.Request.Context()
	box, err := store.ReadTutorMailbox(ctx, s.db, s.secrets, user.ID)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	respond := func() {
		c.JSON(200, gin.H{"account": user.PublicID, "revision": box.Revision, "task": box.Current, "recent": box.Recent})
	}
	if c.Request.Method == "GET" {
		respond()
		return
	}
	var command taskCommand
	if c.ShouldBindJSON(&command) != nil || command.Account != user.PublicID {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	task := box.Current
	if command.Revision != box.Revision {
		studyError(c, 409, api.CodeConflict)
		return
	}
	now := time.Now().UnixMilli()
	wake := int64(0)
	if task == nil || command.ID != task.ID {
		studyError(c, 409, api.CodeConflict)
		return
	}
	switch command.Action {
	case "resume":
		if !s.modelBudget(c, user.ID) {
			return
		}
		settings, modelDoc, readErr := s.readModels(ctx, user.ID)
		model := settings.resolve(settings.Selected)
		if readErr != nil || command.ModelRevision == nil || modelDoc.Revision != *command.ModelRevision || settings.Selected != command.Model || model.Endpoint == "" || model.Name == "" {
			studyError(c, 422, api.CodeInvalidRequest)
			return
		}
		if task.Status != "paused" && task.Status != "failed" {
			studyError(c, 409, api.CodeConflict)
			return
		}
		var cancel context.CancelFunc
		ctx, cancel = context.WithCancel(ctx)
		defer cancel()
		release, lockErr := s.holdTutorThread(ctx, user.ID, task.Thread, cancel)
		if lockErr != nil {
			studyError(c, 409, api.CodeConflict)
			return
		}
		defer release()
		// A resume explicitly authorizes the displayed provider for the remaining steps.
		box.Session = session.ID
		box.Route = settings.Selected
		box.Endpoint = model.Endpoint
		box.TokenBinding = tokenBinding(model)
		task.Model = model.Name
		task.Status = "queued"
		task.Retries = 0
		task.Problem = ""
		wake = now
	case "cancel", "pause":
		if task.Status == "completed" || task.Status == "cancelled" || command.Action == "pause" && task.Status != "queued" && task.Status != "running" {
			studyError(c, 409, api.CodeConflict)
			return
		}
		task.Status = "cancelled"
		if command.Action == "cancel" {
			box.MockParts = nil
		}
		if command.Action == "pause" {
			task.Status = "paused"
		}
		task.Problem = ""
		box.Session = ""
		box.TokenBinding = ""
	default:
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	task.Updated = now
	if err = s.saveTutorProgress(ctx, &box, wake); err != nil {
		if errors.Is(err, store.ErrVersionConflict) {
			studyError(c, 409, api.CodeConflict)
		} else {
			studyError(c, 500, api.CodeInternal)
		}
		return
	}
	respond()
}

const queuedReply = "我已开始分步处理，进度和结果会在这里更新。关闭页面后任务仍会继续。 / Working in the background. Progress and results will appear here."

// Scheduling is an internal tutor action. A model cannot choose the owner,
// destination or goal. The only input is the authenticated learner's message.
func (s *Server) planBackground(ctx context.Context, uid uint64, sid, thread, id, goal, route string, model ielts.Model) (*store.TutorMailbox, string) {
	goal = strings.TrimSpace(goal)
	if len(goal) > 12000 || goal == "" {
		return nil, "请把目标缩短后再发给我。 / Please shorten the goal."
	}
	box, err := store.ReadTutorMailbox(ctx, s.db, s.secrets, uid)
	if err != nil {
		return nil, "暂时无法读取任务。 / Task service unavailable."
	}
	if prev := box.Current; prev != nil {
		replacingFailedPlan := prev.Status == "failed" && prev.MockSets == 0 && requestedMockSets(goal) > 0
		if prev.Status != "cancelled" && prev.Status != "completed" && !replacingFailedPlan {
			return nil, "还有一项任务未结束。请先在对话内继续或取消它。 / Finish or cancel the current task first."
		}
		box.Recent = append([]*store.TutorTask{prev}, box.Recent...)
		box.Recent = box.Recent[:min(len(box.Recent), 4)]
	}
	now := time.Now().UnixMilli()
	box.Current = &store.TutorTask{ID: id, Thread: thread, Goal: goal, Created: now, Updated: now, Steps: []string{}, Outputs: []string{}, Model: model.Name, Status: "queued"}
	box.Session = sid
	box.Endpoint = model.Endpoint
	box.Route = route
	box.TokenBinding = tokenBinding(model)
	return &box, queuedReply
}

// Carry the finished answer into follow-up questions without exposing any
// other conversation, work in progress or provider configuration.
func (s *Server) restoreTaskAnswers(ctx context.Context, uid uint64, thread string, window *ielts.TutorWindow) {
	for i := len(window.Messages) - 1; i > 0; i-- {
		if window.Messages[i].Role != "assistant" || !strings.HasSuffix(window.Messages[i].Content, queuedReply) {
			continue
		}
		box, err := store.ReadTutorMailbox(ctx, s.db, s.secrets, uid)
		if err != nil {
			return
		}
		tasks := append([]*store.TutorTask{box.Current}, box.Recent...)
		for ; i > 0; i-- {
			entry := &window.Messages[i]
			if entry.Role != "assistant" || !strings.HasSuffix(entry.Content, queuedReply) {
				continue
			}
			for j, task := range tasks {
				if task != nil && task.Thread == thread && task.Goal == strings.TrimSpace(window.Messages[i-1].Content) {
					if task.Status == "completed" {
						entry.Content = strings.TrimSuffix(entry.Content, queuedReply) + task.Result
						window.Reported = 0
					}
					if task.Status == "cancelled" {
						entry.Content = strings.TrimSuffix(entry.Content, queuedReply) + "[Cancelled]"
					}
					tasks[j] = nil
					break
				}
			}
		}
		return
	}
}

// The bounded recent-task list is not the conversation history. Replace the
// placeholder in its encrypted thread before the result can leave the list.
func (s *Server) saveTutorProgress(ctx context.Context, box *store.TutorMailbox, wake int64) error {
	task := box.Current
	if task.Status != "completed" && task.Status != "cancelled" {
		return store.WriteTutorMailbox(ctx, s.db, s.secrets, box, wake)
	}
	next := *box
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := store.WriteTutorMailbox(ctx, tx, s.secrets, &next, wake); err != nil {
			return err
		}
		doc, err := store.LoadStudy(ctx, tx, s.secrets, box.UserID, "tutor:"+task.Thread)
		if err != nil || doc.Revision == 0 {
			return err
		}
		var history ielts.TutorWindow
		if err = history.Load(doc.Data); err != nil {
			return err
		}
		for i := len(history.Messages) - 1; i > 0; i-- {
			answer := &history.Messages[i]
			prompt := history.Messages[i-1]
			if answer.Role != "assistant" || !strings.HasSuffix(answer.Content, queuedReply) || prompt.Role != "user" || strings.TrimSpace(prompt.Content) != task.Goal {
				continue
			}
			prefix := strings.TrimSuffix(answer.Content, queuedReply)
			answer.Content = prefix + task.Result
			if task.Status == "cancelled" {
				answer.Content = prefix + "[Cancelled]"
			}
			history.Reported = 0
			doc.Data, err = json.Marshal(history)
			if err != nil {
				return err
			}
			return store.SaveStudy(ctx, tx, s.secrets, doc)
		}
		return nil
	})
	if err == nil {
		box.Revision = next.Revision
	}
	return err
}
