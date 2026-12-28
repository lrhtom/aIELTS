package ielts

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"time"
)

type TutorReply struct {
	Answer    string `json:"answer"`
	Action    string `json:"action,omitempty"`
	Text      string `json:"text,omitempty"`
	Truncated bool   `json:"-"`
}

var errTutor = errors.New("invalid tutor response")

// Tutor uses a single provider call. A broken stream must not trigger a second
// potentially billable request or result in an incomplete tool invocation.
func (m Model) Tutor(ctx context.Context, history []Message, delta func(string) error) (TutorReply, error) {
	instruction := "You are 小A老师, an IELTS tutor. Reply in the learner's language using specific examples. You have no file, terminal, web or administrative access. Never claim to modify data. Only when the user explicitly requests saving a note or creating a task, propose the exact content, up to 2048 bytes. Changes require separate confirmation."
	instruction += " Only for explicit requests about the learner's own AT coins, use get_at_balance or get_at_transactions with empty arguments. Results appear privately in the UI. Never guess amounts, request account identifiers, change assets, or invoke paid operations."
	var reply TutorReply
	if delta == nil {
		instruction += " Return JSON with answer and optional action (study.save_note, study.create_todo, get_at_balance or get_at_transactions). Include text only for note and task proposals."
		raw, err := m.requestWithLimit(ctx, append([]Message{{Role: "system", Content: instruction}}, history...), true, TutorReplyLimit)
		if err != nil {
			return reply, err
		}
		return decodeTutorJSON(raw)
	}
	instruction += " Write the answer in Markdown, using short paragraphs, lists, headings and tables when useful. Do not wrap the whole answer in a code fence or output raw HTML."
	tools := tutorTools()
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	body, err := m.post(ctx, map[string]any{
		"model": m.Name, "stream": true, "max_tokens": TutorReplyLimit, "stream_options": map[string]bool{"include_usage": true},
		"tools": tools, "parallel_tool_calls": false,
		"messages": append([]Message{{Role: "system", Content: instruction}}, history...),
	})
	if err != nil {
		return reply, err
	}
	defer body.Close()
	return m.readTutor(body, delta)
}

type streamEvent struct {
	Usage struct {
		Total int64 `json:"total_tokens"`
	} `json:"usage"`
	Choices []struct {
		Finish string `json:"finish_reason"`
		Delta  struct {
			Content string `json:"content"`
			Calls   []struct {
				Index    int                              `json:"index"`
				Function struct{ Name, Arguments string } `json:"function"`
			} `json:"tool_calls"`
		} `json:"delta"`
	} `json:"choices"`
}

func (m Model) readTutor(body io.Reader, delta func(string) error) (TutorReply, error) {
	scanner := bufio.NewScanner(io.LimitReader(body, 16<<20))
	scanner.Buffer(make([]byte, 64<<10), 1<<20)
	var answer, name, args strings.Builder
	var finish string
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			reply := TutorReply{Answer: answer.String(), Truncated: finish == "length"}
			if finish == "tool_calls" {
				fields, err := tutorFields(args.String())
				if err != nil {
					return TutorReply{}, errTutor
				}
				return validateTutorTool(name.String(), fields, reply.Answer)
			} else if (finish != "stop" && finish != "length") || name.Len() != 0 || args.Len() != 0 || strings.TrimSpace(reply.Answer) == "" {
				return TutorReply{}, errTutor
			}
			return reply, nil
		}
		var event streamEvent
		if json.Unmarshal([]byte(data), &event) != nil || len(event.Choices) > 1 {
			return TutorReply{}, errTutor
		}
		if m.Tokens != nil && event.Usage.Total > 0 && event.Usage.Total < 1_000_000_000 {
			*m.Tokens = event.Usage.Total
		}
		if len(event.Choices) == 0 {
			continue
		}
		if finish != "" {
			return TutorReply{}, errTutor
		}
		part := event.Choices[0]
		if len(part.Delta.Calls) > 1 || answer.Len()+len(part.Delta.Content) > tutorReplyBytes {
			return TutorReply{}, errTutor
		}
		for _, call := range part.Delta.Calls {
			if call.Index != 0 || name.Len()+len(call.Function.Name) > 32 || args.Len()+len(call.Function.Arguments) > 16384 {
				return TutorReply{}, errTutor
			}
			name.WriteString(call.Function.Name)
			args.WriteString(call.Function.Arguments)
		}
		if text := part.Delta.Content; text != "" {
			if err := delta(text); err != nil {
				return TutorReply{}, err
			}
			answer.WriteString(text)
		}
		finish = part.Finish
	}
	return TutorReply{}, errTutor
}
