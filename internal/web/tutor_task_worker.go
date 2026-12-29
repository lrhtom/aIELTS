package web

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// A claim covers exactly one call. Four workers per server, at most one
// in-flight checkpoint per account. Other replicas compete through the CAS.
func (s *Server) watchTutorQueue(ctx context.Context) {
	if s.db == nil || s.secrets == nil || !s.db.Migrator().HasTable(&store.TutorQueue{}) {
		return
	}
	var workers sync.WaitGroup
	defer workers.Wait()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	pool := make(chan struct{}, 4)
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		if len(pool) == cap(pool) {
			continue
		}
		var users []store.TutorQueue
		err := s.db.WithContext(ctx).Model(&store.TutorQueue{}).Where("wake_at > 0 AND wake_at <= ?", time.Now().UnixMilli()).Order("wake_at").Limit(cap(pool)-len(pool)).Select("user_id", "revision", "wake_at").Find(&users).Error
		if err != nil {
			continue
		}
		for _, id := range users {
			pool <- struct{}{}
			workers.Add(1)
			go func(row store.TutorQueue) {
				defer workers.Done()
				defer func() {
					<-pool
					if recover() != nil {
						s.logger.Error("tutor task worker stopped")
					}
				}()
				s.runTutorCheckpoint(ctx, row)
			}(id)
		}
	}
}

func (s *Server) taskLeaseValid(ctx context.Context, box *store.TutorMailbox) bool {
	var revision uint64
	if s.db.WithContext(ctx).Model(&store.TutorQueue{}).Where("user_id = ?", box.UserID).Pluck("revision", &revision).Error != nil || revision != box.Revision {
		return false
	}
	session, err := store.NewSessionStore(s.db).ByID(ctx, box.Session)
	if err != nil || session.UserID != box.UserID || session.RevokedAt != nil || !session.ExpiresAt.After(time.Now()) {
		return false
	}
	owner, err := store.NewUserStore(s.db).ByID(ctx, box.UserID)
	return err == nil && owner.Status == store.StatusActive
}

func (s *Server) runTutorCheckpoint(parent context.Context, row store.TutorQueue) {
	uid := row.UserID
	box, err := store.ReadTutorMailbox(parent, s.db, s.secrets, uid)
	if err != nil || box.Current == nil {
		s.logger.Warn("tutor queue entry unavailable")
		s.db.WithContext(parent).Model(&store.TutorQueue{}).Where("user_id=? AND revision=? AND wake_at=?", uid, row.Revision, row.WakeAt).Update("wake_at", time.Now().Add(time.Minute).UnixMilli())
		return
	}
	if box.Revision != row.Revision {
		return
	}
	task := box.Current
	now := time.Now()
	leaseDuration := 4 * time.Minute
	if task.MockSets > 0 && len(box.MockParts) < 2 {
		leaseDuration = workflowLease
	}
	if task.Status == "running" {
		// Never automatically repeat a provider call of unknown outcome after a crash.
		if task.Updated > now.Add(-leaseDuration).UnixMilli() {
			return
		}
		task.Status = "paused"
		box.Session = ""
		box.TokenBinding = ""
		task.Problem = "interrupted"
		task.Updated = now.UnixMilli()
		_ = store.WriteTutorMailbox(parent, s.db, s.secrets, &box, 0)
		return
	}
	if task.Status != "queued" {
		return
	}
	task.Status = "running"
	task.Updated = now.UnixMilli()
	if store.WriteTutorMailbox(parent, s.db, s.secrets, &box, now.Add(leaseDuration).UnixMilli()) != nil {
		return
	}
	var problem string
	switch {
	case task.MockSets > 0 && task.SavedSets == task.MockSets:
		if !s.taskLeaseValid(parent, &box) {
			problem = "access"
		} else {
			task.Result = fmt.Sprintf("已生成并保存 %d 套完整雅思模考。每套包含听力、阅读、写作和口语，可从「模拟考试」开始作答。", task.SavedSets)
		}
	case task.MockSets > 0 && len(box.MockParts) == len(mockStages)-1:
		err = s.publishMock(parent, box)
		if err == nil {
			return
		}
		switch {
		case errors.Is(err, errTutorStorage):
			problem = "storage"
		case errors.Is(err, errTutorDenied):
			problem = "access"
		default:
			problem = "temporary"
		}
	default:
		problem = s.executeTutorStep(parent, &box)
	}
	task.Updated = time.Now().UnixMilli()
	wake := scheduleTutorStep(task, problem)
	if wake == 0 {
		box.Session = ""
		box.TokenBinding = ""
	}
	save, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err = s.saveTutorProgress(save, &box, wake); err != nil && !errors.Is(err, store.ErrVersionConflict) {
		s.logger.Warn("tutor checkpoint persistence failed")
	}
}

// Persist the retry counter and wake time with the same revision as the
// checkpoint. A retry gets a fresh lease, model check and quota reservation.
func scheduleTutorStep(task *store.TutorTask, problem string) int64 {
	task.Problem = problem
	switch problem {
	case "":
		task.Retries = 0
		if task.Result != "" {
			task.Status = "completed"
			return 0
		}
		task.Status = "queued"
		return task.Updated
	case "rate":
		// Waiting for a rate window is not a provider call or a failed attempt.
		task.Status = "queued"
		task.Problem = ""
		return task.Updated + (10 * time.Second).Milliseconds()
	case "access", "interrupted", "model":
		task.Status = "paused"
		return 0
	case "temporary", "format":
		if task.Retries < tutorRetryLimit {
			task.Retries++
			task.Problem = ""
			task.Status = "queued"
			return task.Updated + tutorRetryDelay(task.Retries).Milliseconds()
		}
		if problem == "temporary" {
			task.Problem = "provider"
		}
	}
	task.Status = "failed"
	return 0
}

func (s *Server) executeTutorStep(parent context.Context, box *store.TutorMailbox) string {
	timeout := 190 * time.Second
	if box.Current.MockSets > 0 && len(box.MockParts) < 2 {
		timeout = workflowTimeout
	}
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()
	if !s.taskLeaseValid(ctx, box) {
		return "access"
	}
	settings, _, err := s.readModels(ctx, box.UserID)
	model := settings.resolve(settings.Selected)
	task := box.Current
	if err != nil || settings.Selected != box.Route || model.Name != task.Model || model.Endpoint != box.Endpoint || tokenBinding(model) != box.TokenBinding {
		return "model"
	}
	input := ielts.TaskCheckpoint{Goal: task.Goal, Steps: task.Steps, Completed: task.Outputs}
	messages, planning, prompt := input.Messages()
	if prompt > ielts.TutorContextLimit-ielts.MaxGenerationTokens {
		return "context"
	}
	callID := uuid.NewString()
	// Listening and reading reserve only uncached units after the claim.
	settle := func(int64) {}
	if task.MockSets == 0 {
		settle, err = s.reserveTutorFor(ctx, box.UserID, callID, prompt)
	} else if stage := len(box.MockParts); stage >= 2 {
		inputSize, sizeErr := ielts.MockPromptBudget(mockInput(task.SavedSets, stage))
		if sizeErr != nil {
			return "context"
		}
		var grant tutorGrant
		grant, err = s.reserveTutorBatch(ctx, box.UserID, []tutorCall{{callID, inputSize}}, minimumExamOutput)
		if err == nil {
			settle = grant.single
			model.WorkflowLimit = grant.output
		}
	}
	if problem := tutorBudgetProblem(err); problem != "" {
		return problem
	}
	if err != nil {
		return "budget"
	}
	// Keep the lease check independent of the HTTP connection. It also stops a
	// provider request after a pause, cancellation, logout or account suspension.
	lease := *box
	go func() {
		tick := time.NewTicker(time.Second)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				if !s.taskLeaseValid(ctx, &lease) {
					cancel()
					return
				}
			}
		}
	}()
	live, _, err := s.readModels(ctx, box.UserID)
	current := live.resolve(live.Selected)
	if err != nil || live.Selected != box.Route || current.Endpoint != box.Endpoint || current.Name != task.Model || tokenBinding(current) != box.TokenBinding {
		settle(1)
		return "model"
	}
	if !s.taskLeaseValid(ctx, box) {
		settle(1)
		return "access"
	}
	if task.MockSets > 0 {
		return s.generateMockPart(ctx, box, model, callID, settle)
	}
	track := s.recordModelRequest(ctx, callID, box.UserID, "tutor-task", &model)
	output, err := model.RunTaskStep(ctx, messages, planning)
	settleTutorUsage(settle, *model.Tokens, err)
	if ctx.Err() != nil {
		track(ctx.Err())
		return "interrupted"
	}
	if err != nil {
		track(err)
		if problem := tutorBudgetProblem(err); problem != "" {
			return problem
		}
		if errors.Is(err, ielts.ErrUnknownDelivery) {
			return "unknown"
		}
		if errors.Is(err, ielts.ErrTutorResponse) {
			return "format"
		}
		if _, retry := tutorReason(err); retry {
			return "temporary"
		}
		return "provider"
	}
	if !s.taskLeaseValid(ctx, box) {
		track(context.Canceled)
		return "access"
	}
	err = acceptTaskOutput(task, output)
	track(err)
	if err != nil {
		return "format"
	}
	return ""
}

func acceptTaskOutput(task *store.TutorTask, output string) error {
	text := strings.TrimSpace(output)
	if text == "" || len(text) > ielts.MaxGenerationBytes || !utf8.ValidString(text) {
		return errors.New("invalid task step")
	}
	if len(task.Steps) == 0 {
		steps, err := ielts.ParseTaskPlan(text)
		if err != nil {
			return err
		}
		task.Steps = steps
	} else if len(task.Outputs) < len(task.Steps) {
		task.Outputs = append(task.Outputs, text)
	} else {
		task.Result = text
	}
	return nil
}
