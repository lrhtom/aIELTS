package web

import (
	"context"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

// Budget before launching any request. The synchronous endpoint has already
// accounted for the first call, the asynchronous endpoint only checks a claim.
func (s *Server) workflowBudget(c *gin.Context, owner uint64, op string, in ielts.WorkflowInput, charged int, cached []ielts.PaperPart) bool {
	count := 1
	if ielts.IsPaper(op, in) {
		batch, err := ielts.NewPaperBatch(in)
		if err != nil {
			studyError(c, http.StatusBadRequest, api.CodeInvalidRequest)
			return false
		}
		count = batch.Len()
		for i := 0; i < batch.Len(); i++ {
			if batch.Cached(cached, i) {
				count--
			}
		}
	}
	for i := charged; i < count; i++ {
		if !s.modelBudget(c, owner) {
			return false
		}
	}
	return true
}

// Tutor workflows reserve the whole batch before dispatch. Website workflows
// already passed workflowBudget at claim time and have no tutor authorization.
func (s *Server) executePaper(ctx context.Context, owner uint64, model ielts.Model, in ielts.WorkflowInput, receipt *workflowReceipt, authorizeTutor func() bool) (ielts.Output, error) {
	batch, err := ielts.NewPaperBatch(in)
	if err != nil {
		return ielts.Output{}, err
	}
	var calls []tutorCall
	var positions []int
	for i := 0; i < batch.Len(); i++ {
		if batch.Cached(receipt.Parts, i) {
			continue
		}
		prompt, err := batch.PromptBudget(i)
		if err != nil {
			return ielts.Output{}, err
		}
		calls = append(calls, tutorCall{uuid.NewString(), prompt})
		positions = append(positions, i)
	}
	var grant tutorGrant
	if authorizeTutor != nil && len(calls) > 0 {
		if !authorizeTutor() {
			return ielts.Output{}, errTutorDenied
		}
		grant, err = s.reserveTutorBatch(ctx, owner, calls, minimumExamOutput)
		if err != nil {
			return ielts.Output{}, err
		}
		model.WorkflowLimit = grant.output
	}

	track := make([]func(error), len(calls))
	meters := make([]ielts.Model, len(calls))
	for i, call := range calls {
		meters[i] = model
		track[i] = s.recordModelRequest(ctx, call.id, owner, "generate", &meters[i])
	}
	results := batch.Generate(ctx, model, receipt.Parts)
	receipt.Parts = make([]ielts.PaperPart, batch.Len())
	for i, result := range results {
		if result.Err == nil {
			receipt.Parts[i] = result.Part
		}
	}
	actual := make([]int64, len(calls))
	for i, position := range positions {
		result := results[position]
		*meters[i].Tokens = result.Tokens
		track[i](result.Err)
		actual[i] = tutorUsage(result.Tokens, result.Err)
		var status ielts.ProviderStatus
		if errors.Is(result.Err, ielts.ErrUnknownDelivery) || errors.Is(result.Err, context.Canceled) || errors.As(result.Err, &status) && (status >= 500 || status == 408) {
			receipt.Uncertain = true
		}
	}
	if grant.settle != nil {
		grant.settle(actual)
	}
	if receipt.Uncertain {
		return ielts.Output{}, ielts.ErrUnknownDelivery
	}
	return batch.Assemble(results)
}

func pairedPapers(listening, reading ielts.WorkflowInput) ielts.WorkflowInput {
	return ielts.WorkflowInput{Skill: "papers", Mode: "paper", Config: map[string]any{"listening": listening.Config, "reading": reading.Config}}
}
