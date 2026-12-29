package ielts

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"sync"
)

// PaperBatch has a fixed shape. No request can choose an arbitrary fan-out,
// provider, or result index. A paired paper is listening 1..4, reading 1..3.
type PaperBatch struct {
	units  []paperUnit
	papers []WorkflowInput
}
type paperUnit struct {
	input              WorkflowInput
	position, expected int
	messages           any
}

type PaperResult struct {
	Part   PaperPart
	Tokens int64
	Err    error
}

var ErrPaperFormat = errors.New("invalid paper unit")

func IsPaper(op string, in WorkflowInput) bool {
	return op == "generate" && in.Mode == "paper" && (in.Skill == "reading" || in.Skill == "listening" || in.Skill == "papers")
}

func NewPaperBatch(in WorkflowInput) (*PaperBatch, error) {
	if !IsPaper("generate", in) {
		return nil, ErrInput
	}
	papers := []WorkflowInput{in}
	if in.Skill == "papers" {
		papers = nil
		for _, skill := range []string{"listening", "reading"} {
			cfg, ok := in.Config[skill].(map[string]any)
			if !ok || cfg["mode"] != "full" || cfg["fullScope"] == "single" {
				return nil, ErrInput
			}
			topic, _ := cfg["topic"].(string)
			papers = append(papers, WorkflowInput{Skill: skill, Mode: "paper", Config: cfg, Topic: topic})
		}
	}
	batch := &PaperBatch{papers: papers}
	for _, paper := range papers {
		count, _, _ := paperSettings(paper)
		if _, err := paperRule(paper); err != nil {
			return nil, err
		}
		field, maximum := "sectionNum", 4
		if paper.Skill == "reading" {
			field, maximum = "passageNum", 3
		}
		for i := 1; i <= count; i++ {
			item := paper
			item.Config = maps.Clone(paper.Config)
			position := i
			if count == 1 {
				position = number(item, field, 1, maximum)
			} else {
				item.Config["fullScope"] = "single"
				item.Config[field] = i
				delete(item.Config, "questionTypes")
			}
			rule, err := instruction("generate", item)
			if err != nil {
				return nil, err
			}
			expected := 0
			if item.Config["mode"] == "full" {
				expected = 10
				if item.Skill == "reading" {
					expected = []int{13, 13, 14}[position-1]
				}
				rule += unitFormat(item.Skill, position, expected)
			}
			messages, err := promptMessages(item, rule)
			if err != nil {
				return nil, err
			}
			batch.units = append(batch.units, paperUnit{item, position, expected, messages})
		}
	}
	return batch, nil
}

func unitFormat(skill string, position, count int) string {
	shape := "parts[0] must contain a nonempty title, paragraphs (array of {key:string,text:string}) and questions. Repeat the complete choices on every matching or judgement question, including true_false and yes_no. Give a full prompt for each item. Use concise evidence and explanations."
	if skill == "listening" {
		shape = fmt.Sprintf("Set parts[0].number to %d. Include a nonempty title, scenario, transcript and questions. ", position)
		switch position {
		case 1:
			shape += "All 10 questions have type form. Add formRows to the part with ten separate {label:string,value:string} objects. Use [Q1] through [Q10] exactly once each inside the value fields. Each prompt must state the field to fill in. No options."
		case 2:
			shape += "Questions 1-5 use multiple_choice with 3 options each. Questions 6-10 use map. Provide mapLabels with 10 objects {key:string,label:string,x:number,y:number}, keys A through J, visible labels A through J, all at distinct positions between 0 and 100. Use only a single letter as each map answer. Omit map options. Include orientation landmarks in mapFeatures at separate coordinates."
		case 3:
			shape += "Questions 1-5 use multiple_choice with 3 options each. Questions 6-10 use matching. Repeat the complete bank of seven options on every matching question."
		case 4:
			shape += "All 10 questions use type article. Include a note with one blank in every prompt. No options."
		}
	}
	return fmt.Sprintf("\nGenerate only %s part %d. Return exactly one JSON object {\"parts\":[{...}]}. %s The flat questions array must have exactly %d objects. Use only the exact allowed type names. Every question needs nonempty string fields type, prompt, answer and explanation. Never use an array for answer. Options must be an array of strings. No nested sections, banks or subquestions. Check all %d items before returning.", skill, position, shape, count, count)
}

func (b *PaperBatch) Len() int { return len(b.units) }

// Bound text input by the encoded message size plus chat framing. The
// server reconciles this conservative estimate with the provider's usage.
func examPromptSize(messages any) (int, error) {
	raw, err := json.Marshal(messages)
	if err != nil || len(raw)+64 > tutorPromptLimit {
		return 0, ErrInput
	}
	return len(raw) + 64, nil
}

func (b *PaperBatch) PromptBudget(i int) (int, error) {
	if i < 0 || i >= len(b.units) {
		return 0, ErrInput
	}
	return examPromptSize(b.units[i].messages)
}

func MockPromptBudget(in WorkflowInput) (int, error) {
	rule, err := instruction("generate", in)
	if err != nil {
		return 0, err
	}
	messages, err := promptMessages(in, rule)
	if err != nil {
		return 0, err
	}
	return examPromptSize(messages)
}

// Fetch in parallel into disjoint slots. Only the transport envelope is
// decoded by workers. Parse the actual material after every request settles.
func (b *PaperBatch) Generate(ctx context.Context, model Model, cached []PaperPart) []PaperResult {
	results := make([]PaperResult, b.Len())
	raw := make([]string, b.Len())
	var wg sync.WaitGroup
	for i, unit := range b.units {
		if i < len(cached) && unit.valid(cached[i]) {
			results[i].Part = cached[i]
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			client := model
			client.Tokens = &results[i].Tokens
			raw[i], results[i].Err = client.completion(ctx, unit.messages, true, true, true)
		}()
	}
	wg.Wait()
	for i, unit := range b.units {
		if results[i].Err != nil || raw[i] == "" {
			continue
		}
		var output struct {
			Parts []PaperPart `json:"parts"`
		}
		if json.Unmarshal([]byte(raw[i]), &output) != nil || len(output.Parts) != 1 || !unit.valid(output.Parts[0]) {
			results[i].Err = ErrPaperFormat
			continue
		}
		part := output.Parts[0]
		if unit.input.Skill == "listening" && unit.expected != 0 {
			part.Number = unit.position
		}
		results[i].Part = part
	}
	return results
}

func (unit paperUnit) valid(part PaperPart) bool {
	if unit.expected != 0 && len(part.Questions) != unit.expected {
		return false
	}
	if unit.input.Skill == "listening" && unit.expected != 0 && part.Number != 0 && part.Number != unit.position {
		return false
	}
	return validPaper(unit.input, []PaperPart{part})
}

func (b *PaperBatch) Cached(parts []PaperPart, i int) bool {
	return i < len(parts) && b.units[i].valid(parts[i])
}

func (b *PaperBatch) Assemble(results []PaperResult) (Output, error) {
	if len(results) != b.Len() {
		return Output{}, ErrPaperFormat
	}
	var out Output
	for _, result := range results {
		if result.Err != nil {
			return Output{}, result.Err
		}
		out.Parts = append(out.Parts, result.Part)
	}
	offset := 0
	for _, paper := range b.papers {
		count, _, _ := paperSettings(paper)
		if !validPaper(paper, out.Parts[offset:offset+count]) {
			return Output{}, ErrPaperFormat
		}
		offset += count
	}
	return out, nil
}
