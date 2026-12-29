package web

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

const workflowTimeout = ielts.PaperTimeout + time.Minute
const workflowLease = workflowTimeout + time.Minute

// Jobs hold only encrypted output and public status, never credentials or prompts.
// The existing document CAS claims a request across concurrent server instances.
type workflowReceipt struct {
	RetrySafe   bool              `json:"retrySafe,omitempty"`
	Parts       []ielts.PaperPart `json:"parts,omitempty"`
	Uncertain   bool              `json:"uncertain,omitempty"`
	TeacherOnly bool
	State       int
	Created     time.Time
	Data        json.RawMessage
}

func workflowKey(uid uint64, op string, model ielts.Model, in ielts.WorkflowInput, slot string) string {
	payload, _ := json.Marshal([]any{uid, op, model.Name, model.Endpoint, in, slot})
	hash := sha256.Sum256(payload)
	return hex.EncodeToString(hash[:])
}

func (s *Server) workflowPoll(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	key := c.Param("key")
	if _, err := hex.DecodeString(key); err != nil || len(key) != 64 {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	s.readWorkflowReceipt(c, u, key)
}

// A lost acknowledgement must not trigger another paid POST. Recompute the
// owner-bound key using the same validated paper input, without claiming it.
func (s *Server) lookupPaperJob(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	if c.GetHeader("X-Workflow-Owner") != u.PublicID {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	slot := c.GetHeader("X-Workflow-Slot")
	var in ielts.WorkflowInput
	if slot == "" || len(slot) > 128 || c.ShouldBindJSON(&in) != nil || !ielts.IsPaper("generate", in) {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	settings, _, err := s.readModels(c.Request.Context(), u.ID)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	key := workflowKey(u.ID, "generate", settings.resolve(settings.Selected), in, slot)
	s.readWorkflowReceipt(c, u, key)
}

func (s *Server) readWorkflowReceipt(c *gin.Context, u *store.User, key string) {
	doc, err := store.LoadStudy(c.Request.Context(), s.db, s.secrets, u.ID, "workflow:"+key)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	var receipt workflowReceipt
	if json.Unmarshal(doc.Data, &receipt) != nil || time.Since(receipt.Created) > 24*time.Hour {
		studyError(c, 404, api.CodeNotFound)
		return
	}
	if receipt.TeacherOnly && u.Role != store.RoleAdmin && !store.IsInstructor(c.Request.Context(), s.db, u.ID) {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	c.Header("X-Workflow-Owner", u.PublicID)
	writeReceipt(c, key, receipt)
}

func writeReceipt(c *gin.Context, key string, receipt workflowReceipt) {
	c.Header("X-Workflow-State", "failed")
	switch receipt.State {
	case 200:
		c.Header("X-Workflow-State", "complete")
		c.Data(200, "application/json", receipt.Data)
	case 202:
		if time.Since(receipt.Created) > workflowLease {
			c.Header("X-Workflow-State", "expired")
			studyError(c, 504, api.CodeInternal)
			return
		}
		c.Header("X-Workflow-State", "running")
		c.Header("Retry-After", "2")
		c.JSON(202, gin.H{"job": key})
	case 400:
		studyError(c, 400, api.CodeInvalidRequest)
	default:
		if receipt.Uncertain {
			c.Header("X-Workflow-State", "uncertain")
		}
		if receipt.RetrySafe && !receipt.Uncertain {
			c.Header("X-Retry-Safe", "true")
		}
		studyError(c, receipt.State, api.CodeInternal)
	}
}

type workflowJob struct {
	doc     store.StudyValue
	ticket  workflowReceipt
	key     string
	claimed bool
}

// HTTP and tutor requests claim the same account-scoped job. Authorization
// belongs to the caller and is checked before starting any new provider work.
func (s *Server) claimWorkflow(ctx context.Context, uid uint64, op string, model ielts.Model, in ielts.WorkflowInput, slot string, authorize func([]ielts.PaperPart) bool) (workflowJob, error) {
	key := workflowKey(uid, op, model, in, slot)
	job := workflowJob{key: key}
	doc, err := store.LoadStudy(ctx, s.db, s.secrets, uid, "workflow:"+key)
	if err != nil {
		return job, err
	}
	var saved []ielts.PaperPart
	if doc.Revision != 0 {
		var prior workflowReceipt
		if err := json.Unmarshal(doc.Data, &prior); err != nil {
			return job, err
		}
		ttl := 20 * time.Second
		if slot != "" {
			ttl = 24 * time.Hour
		}
		if ielts.IsPaper(op, in) && time.Since(prior.Created) < ttl {
			if prior.Uncertain || prior.State == 202 && time.Since(prior.Created) >= workflowLease {
				return job, ielts.ErrUnknownDelivery
			}
			saved = prior.Parts
		}
		if prior.State == 202 {
			ttl = workflowLease
		} else if prior.State != 200 {
			ttl = 0
		}
		if ttl > 0 && time.Since(prior.Created) < ttl {
			job.ticket = prior
			return job, nil
		}
	}
	if !authorize(saved) {
		return job, errTutorDenied
	}
	job.ticket = workflowReceipt{Parts: saved, TeacherOnly: in.Mode == "teacher_draft", State: 202, Created: time.Now().UTC()}
	doc.Data, _ = json.Marshal(job.ticket)
	err = store.SaveStudy(ctx, s.db, s.secrets, doc)
	if errors.Is(err, store.ErrVersionConflict) {
		return job, nil
	}
	if err != nil {
		return job, err
	}
	doc.Revision++
	job.doc, job.claimed = doc, true
	return job, nil
}

func (s *Server) executeWorkflow(ctx context.Context, job workflowJob, op string, model ielts.Model, in ielts.WorkflowInput, track func(error)) (ielts.Output, error) {
	return s.executeClaim(ctx, job, op, model, in, track, nil)
}

func (s *Server) executeClaim(ctx context.Context, job workflowJob, op string, model ielts.Model, in ielts.WorkflowInput, track func(error), authorizePaper func() bool) (out ielts.Output, err error) {
	receipt := job.ticket
	receipt.State = 502
	defer func() {
		if recover() != nil {
			receipt.State, receipt.Data, receipt.Uncertain = 502, nil, true
			err = ielts.ErrUnknownDelivery
		}
		save, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		job.doc.Data, _ = json.Marshal(receipt)
		if saveErr := store.SaveStudy(save, s.db, s.secrets, job.doc); saveErr != nil {
			s.logger.Warn("workflow result unavailable")
			err = ielts.ErrUnknownDelivery
		}
	}()
	paper := ielts.IsPaper(op, in)
	if paper {
		out, err = s.executePaper(ctx, job.doc.UserID, model, in, &receipt, authorizePaper)
		receipt.RetrySafe = errors.Is(err, ielts.ErrPaperFormat) || errors.Is(err, ielts.ErrTutorResponse) || errors.Is(err, ielts.ErrNotSent)
	} else {
		out, err = model.Run(ctx, op, in)
	}
	switch {
	case errors.Is(err, ielts.ErrInput):
		receipt.State = 400
	case errors.Is(err, ielts.ErrUnavailable):
		receipt.State = http.StatusServiceUnavailable
	default:
		if !paper {
			track(err)
		}
		if err == nil {
			receipt.Data, err = json.Marshal(out)
			if err == nil {
				receipt.State = 200
				receipt.Parts = nil
			}
		}
	}
	// Expire only the owner's workflow cache. Never prune learning records.
	s.db.WithContext(ctx).Where("user_id = ? AND name LIKE ? AND updated_at < ?", job.doc.UserID, "workflow:%", receipt.Created.Add(-24*time.Hour)).Delete(&store.StudyDocument{})
	return out, err
}

func (s *Server) workflowStart(c *gin.Context, uid uint64, op string, model ielts.Model, in ielts.WorkflowInput) {
	slot := c.GetHeader("X-Workflow-Slot")
	if len(slot) > 128 {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	job, err := s.claimWorkflow(c.Request.Context(), uid, op, model, in, slot, func(cached []ielts.PaperPart) bool { return s.workflowBudget(c, uid, op, in, 0, cached) })
	if err != nil {
		if errors.Is(err, ielts.ErrUnknownDelivery) {
			c.Header("X-Workflow-State", "uncertain")
			studyError(c, http.StatusConflict, api.CodeConflict)
			return
		}
		if !c.IsAborted() {
			studyError(c, 500, api.CodeInternal)
		}
		return
	}
	if job.claimed {
		var track func(error)
		if !ielts.IsPaper(op, in) {
			track = s.measureModel(c, uid, op, &model)
		}
		go func() {
			run, cancel := context.WithTimeout(context.Background(), workflowTimeout)
			defer cancel()
			_, _ = s.executeWorkflow(run, job, op, model, in, track)
		}()
	}
	writeReceipt(c, job.key, job.ticket)
}

// Join an identical request without initiating a second model call. A lost
// receipt is ambiguous, so it must not cause another paid attempt.
func (s *Server) awaitWorkflow(ctx context.Context, uid uint64, job workflowJob) (ielts.Output, error) {
	receipt := job.ticket
	for receipt.State == 202 {
		select {
		case <-ctx.Done():
			return ielts.Output{}, ctx.Err()
		case <-time.After(500 * time.Millisecond):
		}
		doc, err := store.LoadStudy(ctx, s.db, s.secrets, uid, "workflow:"+job.key)
		if err != nil || json.Unmarshal(doc.Data, &receipt) != nil || time.Since(receipt.Created) > workflowLease {
			return ielts.Output{}, ielts.ErrUnknownDelivery
		}
	}
	var out ielts.Output
	if receipt.State != 200 || receipt.TeacherOnly || json.Unmarshal(receipt.Data, &out) != nil {
		return out, ielts.ErrUnknownDelivery
	}
	return out, nil
}
