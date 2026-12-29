package web

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// The server never accepts a host, vendor, model, cookie or account in a proposal.
// Search results are untrusted observations for a final, tools-disabled response.
type tutorReference struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

func tutorWebSearch(ctx context.Context, query string) ([]tutorReference, error) {
	key := os.Getenv("AIELTS_BRAVE_SEARCH_KEY")
	endpoint := "https://en.wikipedia.org/w/api.php?action=opensearch&format=json&limit=5&search="
	if key != "" {
		endpoint = "https://api.search.brave.com/res/v1/web/search?count=5&q="
	}
	req, err := http.NewRequestWithContext(ctx, "GET", endpoint+url.QueryEscape(query), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "aIELTS/1.0 (educational reference search)")
	if key != "" {
		req.Header.Set("X-Subscription-Token", key)
	}
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == 429 {
		return nil, ielts.ProviderStatus(429)
	}
	if res.StatusCode >= 500 || res.StatusCode == 408 {
		return nil, errTutorBusy
	}
	if res.StatusCode != 200 {
		return nil, errTutorDenied
	}
	dec := json.NewDecoder(io.LimitReader(res.Body, 1<<20))
	var rows []tutorReference
	if key != "" {
		var body struct {
			Web struct{ Results []tutorReference }
		}
		if dec.Decode(&body) != nil {
			return nil, errTutorInvalidResult
		}
		rows = body.Web.Results
	} else {
		var body []json.RawMessage
		var titles, urls []string
		if dec.Decode(&body) != nil || len(body) != 4 || json.Unmarshal(body[1], &titles) != nil || json.Unmarshal(body[3], &urls) != nil || len(titles) != len(urls) {
			return nil, errTutorInvalidResult
		}
		for i, title := range titles {
			rows = append(rows, tutorReference{title, urls[i]})
		}
	}
	out := []tutorReference{}
	for _, row := range rows {
		parsed, err := url.Parse(row.URL)
		if err == nil && parsed.Scheme == "https" && parsed.Hostname() != "" && parsed.User == nil && len(row.URL) <= 2048 && len(row.Title) <= 512 && strings.TrimSpace(row.Title) != "" {
			out = append(out, row)
			if len(out) == 5 {
				break
			}
		}
	}
	return out, nil
}

// Build one of the same typed inputs as the practice pages. No arbitrary
// workflow, model, owner or teacher-only mode is accepted from a tool call.
func tutorWorkflowInput(proposal ielts.TutorReply) (string, ielts.WorkflowInput, error) {
	var in ielts.WorkflowInput
	if proposal.Action == ielts.TutorWorkflow && proposal.Operation == "generate_paper" {
		scope, topic, _ := strings.Cut(proposal.Text, "\n")
		skill, part, one := strings.Cut(scope, ":")
		makeInput := func(skill string) ielts.WorkflowInput {
			cfg := map[string]any{"mode": "full", "fullScope": "all", "topic": topic, "wordCountMin": 1, "wordCountMax": 3}
			if one {
				position, _ := strconv.Atoi(part)
				cfg["fullScope"] = "single"
				if skill == "reading" {
					cfg["passageNum"] = position
				} else {
					cfg["sectionNum"] = position
				}
			}
			return ielts.WorkflowInput{Skill: skill, Mode: "paper", Config: cfg, Topic: topic}
		}
		switch scope {
		case "both":
			return "generate", pairedPapers(makeInput("listening"), makeInput("reading")), nil
		case "reading", "reading:1", "reading:2", "reading:3", "listening", "listening:1", "listening:2", "listening:3", "listening:4":
			return "generate", makeInput(skill), nil
		}
		return "", in, ielts.ErrInput
	}
	first, body, ok := strings.Cut(proposal.Text, "\n")
	first, body = strings.TrimSpace(first), strings.TrimSpace(body)
	if proposal.Action != ielts.TutorWorkflow || !ok || first == "" || body == "" {
		return "", in, ielts.ErrInput
	}
	switch proposal.Operation {
	case "assess_writing":
		in = ielts.WorkflowInput{Skill: "writing", Mode: "essay", Prompt: first, Answer: body}
	case "assess_speaking":
		in = ielts.WorkflowInput{Skill: "speaking", Mode: "oral", Prompt: first, Answer: body}
	case "generate_practice":
		switch first {
		case "reading", "listening", "speaking", "writing":
			return "generate", ielts.WorkflowInput{Skill: first, Topic: body, Config: map[string]any{}}, nil
		}
		return "", in, ielts.ErrInput
	default:
		return "", in, ielts.ErrInput
	}
	return "assess", in, nil
}

func (s *Server) tutorWorkflow(ctx context.Context, c *gin.Context, model ielts.Model, proposal ielts.TutorReply, attempts *tutorAttempts, report func(string) bool) (gin.H, error) {
	user, ok := auth.CurrentUser(c)
	if !ok {
		return nil, errTutorDenied
	}
	operation, in, err := tutorWorkflowInput(proposal)
	if err != nil {
		return nil, err
	}
	var out ielts.Output
	paper := ielts.IsPaper(operation, in)
	slot := ""
	if paper {
		slot = "paper-" + uuid.NewString()
	}
	err = attempts.retry(ctx, func() error {
		settings, _, e := s.readModels(ctx, user.ID)
		if e != nil {
			return errTutorDenied
		}
		live := settings.resolve(settings.Selected)
		if live.Name != model.Name || live.Endpoint != model.Endpoint || live.Key != model.Key {
			return errTutorDenied
		}
		if !report(tutorActivity(proposal)) {
			return context.Canceled
		}
		requestID := uuid.NewString()
		var settle func(int64)
		var reserveErr error
		job, e := s.claimWorkflow(ctx, user.ID, operation, live, in, slot, func([]ielts.PaperPart) bool {
			if paper {
				return attempts.active()
			}
			settle, reserveErr = s.reserveTutor(ctx, c, requestID, len(proposal.Text)+2048)
			return reserveErr == nil
		})
		if reserveErr != nil {
			return errTutorQuota
		}
		if settle != nil && !job.claimed {
			settle(1)
		}
		if e != nil {
			return e
		}
		if !job.claimed {
			out, e = s.awaitWorkflow(ctx, user.ID, job)
			return e
		}
		if paper {
			out, e = s.executeClaim(ctx, job, operation, live, in, nil, attempts.active)
			return e
		}
		track := s.measureRequest(c, requestID, user.ID, operation, &live)
		out, e = s.executeWorkflow(ctx, job, operation, live, in, track)
		if settle != nil {
			settleTutorUsage(settle, *live.Tokens, e)
		}
		if e == nil || errors.Is(e, ielts.ErrNotSent) || errors.Is(e, ielts.ErrInput) || errors.Is(e, ielts.ErrUnavailable) {
			return e
		}
		var status ielts.ProviderStatus
		if errors.As(e, &status) && status < 500 && status != 408 {
			return e
		}
		// A gateway error or a lost response may hide a completed, billable job.
		// Only consult its receipt. Never re-submit the paid request.
		job.ticket.State = 202
		out, e = s.awaitWorkflow(ctx, user.ID, job)
		if e != nil {
			return ielts.ErrUnknownDelivery
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !report("organizing") {
		return nil, context.Canceled
	}
	if paper {
		return gin.H{"skill": in.Skill, "parts": out.Parts}, nil
	}
	if operation == "assess" {
		return gin.H{"feedback": out.Feedback, "skill": in.Skill}, nil
	}
	return gin.H{"prompt": out.Prompt, "skill": in.Skill, "passage": out.Passage, "choices": out.Choices, "correct": out.Correct, "explanation": out.Explanation}, nil
}
