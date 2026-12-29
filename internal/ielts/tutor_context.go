package ielts

import (
	"bytes"
	"encoding/json"
	"sync"
	"unicode/utf8"

	"github.com/tiktoken-go/tokenizer"
)

const (
	TutorContextLimit = 256_000
	tutorPromptLimit  = TutorContextLimit - MaxGenerationTokens
	// Reserve room for the system instruction, tool schemas and chat framing.
	tutorOverhead = 4096
	// Wire bounds are independent of the token limits and allow multibyte text.
	TutorInputBytes = 512 << 10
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
	Summary        []TutorExcerpt `json:"summary,omitempty"`
	Compacted      int            `json:"compacted,omitempty"`
	includeSummary bool

	Messages []Message `json:"messages"`
	Model    string    `json:"model"`
	Reported int       `json:"reported"`
}

func (w *TutorWindow) Load(data []byte) error {
	*w = TutorWindow{}
	data = bytes.TrimSpace(data)
	if len(data) > 0 && data[0] == '[' {
		// Legacy documents were bare message arrays.
		return json.Unmarshal(data, &w.Messages)
	}
	return json.Unmarshal(data, w)
}

// Prepare retains whole exchanges and compacts older ones before sending.
// The current user message is never truncated, even if the summary must wait.
func (w *TutorWindow) Prepare(model, question string) (int, error) {
	if len(w.Messages)%2 != 0 {
		return 0, ErrInput
	}
	if model != w.Model {
		w.Reported = 0
	}
	w.Model = model
	w.Messages = append(w.Messages, Message{Role: "user", Content: question})
	used, err := w.fit(0)
	if err != nil {
		w.Messages = w.Messages[:len(w.Messages)-1]
		return 0, err
	}
	w.Reported = 0
	return used, nil
}

// FitTrace gives observations priority over old history on long ReAct turns.
func (w *TutorWindow) FitTrace(traceTokens int) (int, error) {
	if traceTokens < 0 || traceTokens > tutorPromptLimit || len(w.Messages)%2 != 1 {
		return 0, ErrInput
	}
	return w.fit(traceTokens)
}

func (w *TutorWindow) fit(traceTokens int) (int, error) {
	last := len(w.Messages) - 1
	used := tutorOverhead + traceTokens + 4 + countTutorText(w.Messages[last].Content)
	if used > tutorPromptLimit {
		return 0, ErrInput
	}
	costs := make([]int, last/2)
	total := 0
	for i := range costs {
		user, answer := w.Messages[2*i], w.Messages[2*i+1]
		if user.Role != "user" || answer.Role != "assistant" {
			return 0, ErrInput
		}
		costs[i] = 8 + countTutorText(user.Content) + countTutorText(answer.Content)
		total += costs[i]
	}
	// Keep the provider correction conservative for the retained raw turns.
	summaryCost := w.summaryCost()
	adjusted := max(total, w.Reported-tutorOverhead-summaryCost)
	first := len(costs)
	space := summaryCost
	if used+adjusted+space > tutorPromptLimit {
		space = summaryBudget
	}
	for first > 0 {
		cost := int((int64(costs[first-1])*int64(adjusted) + int64(total) - 1) / int64(total))
		if used+cost+space > tutorPromptLimit {
			break
		}
		used += cost
		first--
	}
	if first > 0 {
		w.summarize(w.Messages[:2*first])
		w.Messages = append([]Message(nil), w.Messages[2*first:]...)
		summaryCost = w.summaryCost()
	}
	w.includeSummary = summaryCost > 0 && used+summaryCost <= tutorPromptLimit
	if w.includeSummary {
		used += summaryCost
	}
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
