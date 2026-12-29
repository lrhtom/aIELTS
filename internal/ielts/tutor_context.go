package ielts

import (
	"bytes"
	"encoding/json"
	"sync"
	"unicode/utf8"

	"github.com/tiktoken-go/tokenizer"
)

const (
	TutorContextLimit = 100_000
	TutorReplyLimit   = 10_000
	tutorPromptLimit  = TutorContextLimit - TutorReplyLimit
	// Reserve room for the system instruction, tool schemas and chat framing.
	tutorOverhead = 1536
	// Wire bounds are independent of the token limits and allow multibyte text.
	TutorInputBytes = 512 << 10
	tutorReplyBytes = 256 << 10
)

// The embedded vocabulary does not send text to a tokenizer service. Models
// may tokenize differently, so prefer the provider's actual usage when known.
var tutorCodec = sync.OnceValues(func() (tokenizer.Codec, error) {
	return tokenizer.Get(tokenizer.O200kBase)
})

func countTutorText(text string) int {
	codec, err := tutorCodec()
	if err != nil {
		return len(text)
	}
	// Bound the cost of unbroken input such as an accidentally pasted data URI.
	total := 0
	for len(text) > 0 {
		end := min(len(text), 4096)
		for end < len(text) && !utf8.RuneStart(text[end]) {
			end--
		}
		n, err := codec.Count(text[:end])
		if err != nil {
			n = end
		}
		total += n
		text = text[end:]
	}
	return total
}

// TutorWindow is kept in the account's encrypted thread document. Usage
// metadata stays outside Messages and is never forwarded as model input.
type TutorWindow struct {
	Messages []Message `json:"messages"`
	Model    string    `json:"model"`
	Reported int       `json:"reported"`
}

func (w *TutorWindow) Load(data []byte) error {
	data = bytes.TrimSpace(data)
	if len(data) > 0 && data[0] == '[' {
		// Legacy documents were bare message arrays.
		return json.Unmarshal(data, &w.Messages)
	}
	return json.Unmarshal(data, w)
}

// Prepare keeps only the newest complete exchanges that fit alongside the
// current user question and a full reply. Never truncate the new question.
func (w *TutorWindow) Prepare(model, question string) (int, error) {
	used := tutorOverhead + 4 + countTutorText(question)
	if used > tutorPromptLimit || len(w.Messages)%2 != 0 {
		return 0, ErrInput
	}
	costs := make([]int, len(w.Messages)/2)
	total := 0
	for i := range costs {
		user, answer := w.Messages[2*i], w.Messages[2*i+1]
		if user.Role != "user" || answer.Role != "assistant" {
			return 0, ErrInput
		}
		costs[i] = 8 + countTutorText(user.Content) + countTutorText(answer.Content)
		total += costs[i]
	}
	// If the provider counted more tokens, scale the retained history up.
	// Ignore the previous measurement after changing models.
	adjusted := total
	if w.Model == model {
		adjusted = max(total, w.Reported-tutorOverhead)
	}
	first := len(costs)
	for first > 0 {
		cost := int((int64(costs[first-1])*int64(adjusted) + int64(total) - 1) / int64(total))
		if used+cost > tutorPromptLimit {
			break
		}
		used += cost
		first--
	}
	w.Messages = append(w.Messages[2*first:], Message{Role: "user", Content: question})
	w.Model = model
	w.Reported = 0
	return used, nil
}

func (w *TutorWindow) Finish(answer string, prompt int, reported int64) int {
	w.Messages = append(w.Messages, Message{Role: "assistant", Content: answer})
	if reported > 0 {
		w.Reported = int(reported)
		return w.Reported
	}
	return prompt + 4 + countTutorText(answer)
}
