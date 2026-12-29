package web

import (
	"context"
	"encoding/json"
	"errors"
	"git.nite07.com/nite/engram/internal/auth"
	"git.nite07.com/nite/engram/internal/ielts"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"io"
	"net/http"
	"net/url"
	"os"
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

func (s *Server) tutorWorkflow(ctx context.Context, c *gin.Context, model ielts.Model, proposal ielts.TutorReply, attempts *tutorAttempts) (gin.H, error) {
	user, ok := auth.CurrentUser(c)
	if !ok {
		return nil, errTutorDenied
	}
	// The model is pinned at turn start. Revocation or a model change cancels this
	// additional, explicitly approved request instead of rerouting private material.
	settings, _, err := s.readModels(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	live := settings.resolve(settings.Selected)
	if live.Name != model.Name || live.Endpoint != model.Endpoint || live.Key != model.Key {
		return nil, errTutorDenied
	}
	first, body, _ := strings.Cut(proposal.Text, "\n")
	operation := "assess"
	in := ielts.WorkflowInput{Prompt: strings.TrimSpace(first), Answer: strings.TrimSpace(body)}
	switch proposal.Operation {
	case "assess_writing":
		in.Skill = "writing"
	case "assess_speaking":
		in.Skill = "speaking"
	case "generate_practice":
		operation = "generate"
		in = ielts.WorkflowInput{Skill: strings.TrimSpace(first), Topic: strings.TrimSpace(body)}
	default:
		return nil, errTutorDenied
	}
	settle, err := s.reserveTutor(ctx, c, uuid.NewString(), len(proposal.Text)+2048)
	if err != nil {
		return nil, errTutorQuota
	}
	track := s.measureRequest(c, uuid.NewString(), user.ID, operation, &live)
	var out ielts.Output
	// Reserve once and retry only a rejected or definitely unsent request.
	// An interrupted response may have already incurred a charge.
	err = attempts.run(ctx, func() error {
		if attempts.count > 1 {
			current, _, e := s.readModels(ctx, user.ID)
			if e != nil {
				return errTutorDenied
			}
			selected := current.resolve(current.Selected)
			if selected.Name != live.Name || selected.Endpoint != live.Endpoint || selected.Key != live.Key {
				return errTutorDenied
			}
		}
		var e error
		out, e = live.Run(ctx, operation, in)
		if e == nil || errors.Is(e, ielts.ErrNotSent) || errors.Is(e, ielts.ErrInput) || errors.Is(e, ielts.ErrUnavailable) {
			return e
		}
		var status ielts.ProviderStatus
		if errors.As(e, &status) {
			return e
		}
		return ielts.ErrUnknownDelivery
	})
	settle(*live.Tokens)
	track(err)
	if err != nil {
		return nil, err
	}
	if operation == "assess" {
		return gin.H{"feedback": out.Feedback, "skill": in.Skill}, nil
	}
	return gin.H{"prompt": out.Prompt, "skill": in.Skill, "passage": out.Passage, "choices": out.Choices, "correct": out.Correct, "explanation": out.Explanation}, nil
}
