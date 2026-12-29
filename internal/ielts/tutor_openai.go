package ielts

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"

	"github.com/openai/openai-go/v3"
	"github.com/openai/openai-go/v3/option"
	"github.com/openai/openai-go/v3/packages/ssestream"
)

// Use a service with explicit options. A learner's custom provider must never
// inherit OPENAI_API_KEY, project headers or a base URL from the host.
func (m Model) tutorClient() (openai.ChatCompletionService, error) {
	endpoint, err := url.Parse(m.Endpoint)
	if err != nil || endpoint.User != nil || endpoint.Hostname() == "" || endpoint.RawQuery != "" || endpoint.Fragment != "" || m.Name == "" {
		return openai.ChatCompletionService{}, ErrUnavailable
	}
	host := endpoint.Hostname()
	if endpoint.Scheme != "https" && !(endpoint.Scheme == "http" && (host == "127.0.0.1" || host == "localhost" || host == "::1")) {
		return openai.ChatCompletionService{}, ErrUnavailable
	}
	client := &http.Client{
		Transport:     tutorTransport{endpoint: *endpoint},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	return openai.NewChatCompletionService(
		option.WithBaseURL(endpoint.Scheme+"://"+endpoint.Host+"/"),
		option.WithAPIKey(m.Key),
		option.WithHTTPClient(client),
		option.WithMaxRetries(0),
	), nil
}

func (m Model) tutorParams(instruction string, history []Message) (openai.ChatCompletionNewParams, error) {
	params := openai.ChatCompletionNewParams{
		Model:     m.Name,
		MaxTokens: openai.Int(MaxGenerationTokens),
		Messages:  []openai.ChatCompletionMessageParamUnion{openai.SystemMessage(instruction)},
	}
	for _, item := range history {
		switch item.Role {
		case "assistant":
			params.Messages = append(params.Messages, openai.AssistantMessage(item.Content))
		case "user":
			params.Messages = append(params.Messages, openai.UserMessage(item.Content))
		default:
			return params, ErrInput
		}
	}
	return params, nil
}

func sdkFailure(err error) error {
	var status *openai.Error
	var op *net.OpError
	switch {
	case errors.Is(err, context.Canceled):
		return context.Canceled
	case errors.As(err, &status):
		return ProviderStatus(status.StatusCode)
	case errors.As(err, &op) && op.Op == "dial":
		return ErrNotSent
	case errors.Is(err, ErrTutorResponse):
		return ErrTutorResponse
	default:
		return ErrUnknownDelivery
	}
}

// Existing model settings contain a complete endpoint, not an API root.
// Preserve the exact host and path, including custom provider prefixes.
type tutorTransport struct{ endpoint url.URL }

func (t tutorTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	r := req.Clone(req.Context())
	endpoint := t.endpoint
	r.URL = &endpoint
	r.Host = endpoint.Host
	response, err := http.DefaultTransport.RoundTrip(r)
	if err != nil {
		return nil, err
	}
	if response.StatusCode == http.StatusOK && strings.HasPrefix(response.Header.Get("Content-Type"), "text/event-stream") {
		response.Body = newTutorEvents(response.Body)
	} else {
		// Some compatible providers send JSON with the default text/plain header.
		if response.StatusCode == http.StatusOK && strings.HasPrefix(response.Header.Get("Content-Type"), "text/plain") {
			response.Header.Set("Content-Type", "application/json")
		}
		response.Body = struct {
			io.Reader
			io.Closer
		}{io.LimitReader(response.Body, maxCompletionBodyBytes), response.Body}
	}
	return response, nil
}

// Some compatible providers omit blank lines between complete JSON events.
// Normalize those lines for the SDK and reject truncated streams without DONE.
type tutorEvents struct {
	io.Closer
	scanner *bufio.Scanner
	buf     string
	done    bool
}

func newTutorEvents(body io.ReadCloser) *tutorEvents {
	sc := bufio.NewScanner(io.LimitReader(body, 64<<20))
	sc.Buffer(make([]byte, 64<<10), maxCompletionBodyBytes)
	return &tutorEvents{Closer: body, scanner: sc}
}

func (s *tutorEvents) Read(dst []byte) (int, error) {
	for s.buf == "" {
		if s.done {
			return 0, io.EOF
		}
		if !s.scanner.Scan() {
			return 0, ErrTutorResponse
		}
		raw, ok := strings.CutPrefix(strings.TrimSpace(s.scanner.Text()), "data:")
		if !ok {
			continue
		}
		raw = strings.TrimSpace(raw)
		s.done = raw == "[DONE]"
		if !s.done && !strings.HasPrefix(raw, "{") {
			return 0, ErrTutorResponse
		}
		s.buf = "data: " + raw + "\n\n"
	}
	n := copy(dst, s.buf)
	s.buf = s.buf[n:]
	return n, nil
}

func (m Model) recordTutorTokens(n int64) {
	if m.Tokens != nil && n > 0 && n < 1_000_000_000 {
		*m.Tokens = n
	}
}

func (m Model) consumeTutor(stream *ssestream.Stream[openai.ChatCompletionChunk], delta func(string) error) (TutorReply, error) {
	var answer, reasoning strings.Builder
	var calls [MaxTutorCalls]tutorCall
	count := 0
	var finish string
	for stream.Next() {
		event := stream.Current()
		m.recordTutorTokens(event.Usage.TotalTokens)
		if len(event.Choices) == 0 {
			continue
		}
		if len(event.Choices) != 1 || finish != "" {
			return TutorReply{}, ErrTutorResponse
		}
		part := event.Choices[0]
		if field, ok := part.Delta.JSON.ExtraFields["reasoning_content"]; ok {
			var fragment string
			if json.Unmarshal([]byte(field.Raw()), &fragment) != nil || reasoning.Len()+len(fragment) > MaxGenerationBytes {
				return TutorReply{}, ErrTutorResponse
			}
			reasoning.WriteString(fragment)
		}
		if answer.Len()+len(part.Delta.Content) > MaxGenerationBytes {
			return TutorReply{}, ErrTutorResponse
		}
		for _, partCall := range part.Delta.ToolCalls {
			if partCall.Index < 0 || partCall.Index >= MaxTutorCalls {
				return TutorReply{}, ErrTutorBatch
			}
			count = max(count, int(partCall.Index)+1)
			call := &calls[partCall.Index]
			if partCall.ID != "" {
				if len(partCall.ID) > 256 || (call.id != "" && call.id != partCall.ID) {
					return TutorReply{}, ErrTutorBatch
				}
				call.id = partCall.ID
			}
			if len(call.name)+len(partCall.Function.Name) > 32 || len(call.args)+len(partCall.Function.Arguments) > 16384 {
				return TutorReply{}, ErrTutorBatch
			}
			call.name += partCall.Function.Name
			call.args += partCall.Function.Arguments
		}
		if text := part.Delta.Content; text != "" && count == 0 {
			if err := delta(text); err != nil {
				return TutorReply{}, err
			}
			answer.WriteString(text)
		}
		finish = part.FinishReason
	}
	if err := stream.Err(); err != nil {
		return TutorReply{}, sdkFailure(err)
	}
	reply := TutorReply{Answer: answer.String(), Truncated: finish == "length"}
	if finish == "tool_calls" {
		raw, _ := json.Marshal(reasoning.String())
		return parseTutorCalls(calls[:count], reply.Answer, string(raw))
	}
	if (finish != "stop" && finish != "length") || count != 0 || strings.TrimSpace(reply.Answer) == "" {
		return TutorReply{}, ErrTutorResponse
	}
	return reply, nil
}
