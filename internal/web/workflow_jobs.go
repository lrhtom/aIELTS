package web

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"git.nite07.com/nite/engram/internal/api"
	"git.nite07.com/nite/engram/internal/ielts"
	"git.nite07.com/nite/engram/internal/store"
	"github.com/gin-gonic/gin"
)

// Jobs hold only encrypted output and public status, never credentials or prompts.
// The existing document CAS claims a request across concurrent server instances.
type workflowReceipt struct {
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
	switch receipt.State {
	case 200:
		c.Data(200, "application/json", receipt.Data)
	case 202:
		if time.Since(receipt.Created) > 6*time.Minute {
			studyError(c, 504, api.CodeInternal)
			return
		}
		c.Header("Retry-After", "2")
		c.JSON(202, gin.H{"job": key})
	case 400:
		studyError(c, 400, api.CodeInvalidRequest)
	default:
		studyError(c, receipt.State, api.CodeInternal)
	}
}

func (s *Server) workflowStart(c *gin.Context, uid uint64, op string, model ielts.Model, in ielts.WorkflowInput) {
	slot := c.GetHeader("X-Workflow-Slot")
	if len(slot) > 128 {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	key := workflowKey(uid, op, model, in, slot)
	ctx := c.Request.Context()
	doc, err := store.LoadStudy(ctx, s.db, s.secrets, uid, "workflow:"+key)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	var prior workflowReceipt
	if doc.Revision != 0 {
		if json.Unmarshal(doc.Data, &prior) != nil {
			studyError(c, 500, api.CodeInternal)
			return
		}
		ttl := 20 * time.Second
		if slot != "" {
			ttl = 24 * time.Hour
		}
		if prior.State == 202 {
			ttl = 6 * time.Minute
		} else if prior.State != 200 {
			ttl = 0
		}
		if time.Since(prior.Created) < ttl {
			writeReceipt(c, key, prior)
			return
		}
	}
	if !s.modelBudget(c, uid) {
		return
	}
	now := time.Now().UTC()
	pending := workflowReceipt{TeacherOnly: in.Mode == "teacher_draft", State: 202, Created: now}
	doc.Data, _ = json.Marshal(pending)
	err = store.SaveStudy(ctx, s.db, s.secrets, doc)
	if errors.Is(err, store.ErrVersionConflict) {
		writeReceipt(c, key, pending)
		return
	}
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	doc.Revision++
	track := s.measureModel(c, uid, op, &model)
	// Only the immutable input, model and usage recorder cross the request boundary.
	go func() {
		run, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		receipt := workflowReceipt{TeacherOnly: in.Mode == "teacher_draft", State: 502, Created: now}
		defer func() {
			if recover() != nil {
				receipt.State = 502
				receipt.Data = nil
			}
			save, stop := context.WithTimeout(context.Background(), 5*time.Second)
			defer stop()
			doc.Data, _ = json.Marshal(receipt)
			if err := store.SaveStudy(save, s.db, s.secrets, doc); err != nil {
				s.logger.Warn("workflow result unavailable")
			}
		}()
		result, err := model.Run(run, op, in)
		switch {
		case errors.Is(err, ielts.ErrInput):
			receipt.State = 400
		case errors.Is(err, ielts.ErrUnavailable):
			receipt.State = http.StatusServiceUnavailable
		default:
			track(err)
			if err == nil {
				receipt.Data, err = json.Marshal(result)
				if err == nil {
					receipt.State = 200
				}
			}
		}
		// Expire only this account's workflow cache. Learning records are never pruned.
		s.db.WithContext(run).Where("user_id = ? AND name LIKE ? AND updated_at < ?", uid, "workflow:%", now.Add(-24*time.Hour)).Delete(&store.StudyDocument{})
	}()
	writeReceipt(c, key, pending)
}
