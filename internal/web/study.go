package web

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func studyError(c *gin.Context, status int, code string) {
	c.AbortWithStatusJSON(status, gin.H{"error": gin.H{"code": code, "message": api.ErrorMessage(c.Request.Context(), code)}})
}

func (s *Server) classes(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	teaching := c.Query("view") == "teacher"
	if c.Request.Method == http.MethodPost {
		var in store.ClassCommand
		if c.ShouldBindJSON(&in) != nil {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		err := store.ChangeClass(ctx, s.db, u, in)
		switch {
		case errors.Is(err, store.ErrClassDenied), errors.Is(err, gorm.ErrRecordNotFound):
			studyError(c, 403, api.CodeForbidden)
			return
		case errors.Is(err, store.ErrClassInput):
			studyError(c, 400, api.CodeInvalidRequest)
			return
		case errors.Is(err, store.ErrVersionConflict):
			studyError(c, 409, api.CodeConflict)
			return
		case err != nil:
			studyError(c, 500, api.CodeInternal)
			return
		}
		if in.Action == "grant" || in.Action == "revoke" {
			c.JSON(200, gin.H{"ok": true})
			return
		}
	}
	rooms, err := store.Classes(ctx, s.db, u, teaching)
	if errors.Is(err, store.ErrClassDenied) {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	c.JSON(200, gin.H{"classes": rooms, "account": u.PublicID})
}

func (s *Server) walletHistory(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	records, err := store.LoadActivityArchive(c.Request.Context(), s.db, s.secrets, u.ID)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	c.JSON(200, gin.H{"account": u.PublicID, "archive": records})
}

func (s *Server) changeWallet(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	var input struct {
		store.WalletCommand
		Account string `json:"account"`
	}
	if c.ShouldBindJSON(&input) != nil || input.Account != u.PublicID {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	w, err := store.AccountWallet(c.Request.Context(), s.db, s.secrets, u.ID, &input.WalletCommand)
	switch {
	case errors.Is(err, store.ErrWalletInput):
		studyError(c, 400, api.CodeInvalidRequest)
	case errors.Is(err, store.ErrVersionConflict):
		studyError(c, 409, api.CodeConflict)
	case err != nil:
		studyError(c, 500, api.CodeInternal)
	default:
		c.JSON(200, gin.H{"account": u.PublicID, "wallet": w})
	}
}

func (s *Server) studyGet(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	value, err := store.LoadStudy(c.Request.Context(), s.db, s.secrets, u.ID, "learning")
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	wallet, err := store.ReadWallet(c.Request.Context(), s.db, s.secrets, u.ID)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	c.JSON(200, gin.H{"serverTime": time.Now().UnixMilli(), "account": u.PublicID, "revision": value.Revision, "data": value.Data, "wallet": wallet})
}

// Only private learning content is synchronized. Authorization, account
// settings, balances and teacher actions live behind separate handlers.
func (s *Server) studyPut(c *gin.Context) {
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	var input struct {
		Account  string                     `json:"account"`
		Revision uint64                     `json:"revision"`
		Data     map[string]json.RawMessage `json:"data"`
	}
	if c.ShouldBindJSON(&input) != nil || input.Account != u.PublicID || len(input.Data) == 0 {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	for key, raw := range input.Data {
		switch key {
		case "goals", "dailyStudySeconds", "readingConfig", "readingUnderlines", "readingHighlights", "readingAnswers", "listeningConfig", "listeningAnswers", "historyState", "bankFavorites", "practice", "importedLibrary", "bankTemplates":
			if len(raw) == 0 || raw[0] != '{' {
				studyError(c, 400, api.CodeInvalidRequest)
				return
			}
		case "memories", "plans", "notebooks", "customDecks", "writingSets", "writingDrafts", "writingLessons", "speakingSessions", "listeningSections", "readingPassages", "markdownNotes", "shortcuts", "workshopProjects", "cart", "threads", "words", "notes", "tasks", "archive", "exams", "paperJobs":
			if len(raw) == 0 || raw[0] != '[' {
				studyError(c, 400, api.CodeInvalidRequest)
				return
			}
		default:
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
	}
	data, err := json.Marshal(input.Data)
	if err != nil || len(data) > 12<<20 {
		studyError(c, 413, api.CodeRequestTooLarge)
		return
	}
	prev, err := store.LoadStudy(c.Request.Context(), s.db, s.secrets, u.ID, "learning")
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	if prev.Revision != input.Revision {
		studyError(c, 409, api.CodeConflict)
		return
	}
	if rejected := rejectedStudyFields(prev.Data, data, u.Role == store.RoleAdmin, time.Now()); len(rejected) > 0 {
		c.AbortWithStatusJSON(422, gin.H{
			"error":    gin.H{"code": api.CodeInvalidRequest, "message": api.ErrorMessage(c.Request.Context(), api.CodeInvalidRequest)},
			"rejected": rejected,
		})
		return
	}
	value := store.StudyValue{UserID: u.ID, Name: "learning", Revision: input.Revision, Data: data}
	err = store.SaveStudy(c.Request.Context(), s.db, s.secrets, value)
	if errors.Is(err, store.ErrVersionConflict) {
		studyError(c, 409, api.CodeConflict)
		return
	}
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	c.JSON(200, gin.H{"revision": input.Revision + 1})
}

func (s *Server) runWorkflow(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	user, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	op := c.Param("operation")
	if account := c.GetHeader("X-Workflow-Owner"); account != "" && account != user.PublicID {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	c.Header("X-Workflow-Owner", user.PublicID)
	if (op == "audio" || op == "transcribe" || c.GetHeader("Prefer") != "respond-async") && !s.modelBudget(c, user.ID) {
		return
	}
	if op == "transcribe" {
		s.transcribeSpeaking(c)
		return
	}
	if op == "audio" {
		var input ielts.Narration
		if c.ShouldBindJSON(&input) != nil {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		audio, err := ielts.RenderAudio(c.Request.Context(), input)
		switch {
		case errors.Is(err, ielts.ErrInput):
			studyError(c, 400, api.CodeInvalidRequest)
		case errors.Is(err, ielts.ErrUnavailable):
			studyError(c, 503, api.CodeInternal)
		case err != nil:
			studyError(c, 502, api.CodeInternal)
		default:
			c.Data(200, "audio/mpeg", audio)
		}
		return
	}
	if op != "generate" && op != "assess" {
		studyError(c, 404, api.CodeNotFound)
		return
	}
	var in ielts.WorkflowInput
	if c.ShouldBindJSON(&in) != nil {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	if in.Mode == "teacher_draft" && user.Role != store.RoleAdmin && !store.IsInstructor(c.Request.Context(), s.db, user.ID) {
		studyError(c, 403, api.CodeForbidden)
		return
	}
	settings, _, readErr := s.readModels(c.Request.Context(), user.ID)
	if readErr != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	model := settings.resolve(settings.Selected)
	if c.GetHeader("Prefer") == "respond-async" {
		s.workflowStart(c, user.ID, op, model, in)
		return
	}
	if !s.workflowBudget(c, user.ID, op, in, 1, nil) {
		return
	}
	requestID := c.Writer.Header().Get("X-Request-ID")
	start := time.Now()
	defer func() {
		s.logger.Info("workflow", "request_id", requestID, "operation", op, "elapsed_ms", time.Since(start).Milliseconds(), "status", c.Writer.Status())
	}()
	track := s.measureModel(c, user.ID, op, &model)
	result, err := model.Run(c.Request.Context(), op, in)
	if !errors.Is(err, ielts.ErrInput) && !errors.Is(err, ielts.ErrUnavailable) {
		track(err)
	}
	if errors.Is(err, ielts.ErrInput) {
		studyError(c, 400, api.CodeInvalidRequest)
		return
	}
	if errors.Is(err, ielts.ErrUnavailable) {
		studyError(c, http.StatusServiceUnavailable, api.CodeInternal)
		return
	}
	if err != nil {
		studyError(c, http.StatusBadGateway, api.CodeInternal)
		return
	}
	c.JSON(200, result)
}

func (s *Server) measureModel(c *gin.Context, uid uint64, op string, model *ielts.Model) func(error) {
	return s.measureRequest(c, c.Writer.Header().Get("X-Request-ID"), uid, op, model)
}

func (s *Server) measureRequest(c *gin.Context, requestID string, uid uint64, op string, model *ielts.Model) func(error) {
	return s.recordModelRequest(c.Request.Context(), requestID, uid, op, model)
}
func (s *Server) recordModelRequest(ctx context.Context, requestID string, uid uint64, op string, model *ielts.Model) func(error) {
	record := store.ModelUsage{RequestID: requestID, UserID: uid, Model: model.Name, Operation: op, CreatedAt: time.Now().UTC()}
	model.Tokens = &record.Tokens
	parent := context.WithoutCancel(ctx)
	return func(err error) {
		record.Success = err == nil
		record.Failure = modelFailureCode(err)
		record.ElapsedMS = time.Since(record.CreatedAt).Milliseconds()
		ctx, cancel := context.WithTimeout(parent, 500*time.Millisecond)
		defer cancel()
		if dbErr := s.db.WithContext(ctx).Create(&record).Error; dbErr != nil {
			s.logger.Warn("model usage unavailable", "request_id", record.RequestID)
		}
	}
}
