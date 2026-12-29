package ielts

import (
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var writing = skillCatalog[struct {
	Types, Topics, Opinions, Styles map[string]string
	Areas                           []string
}]("writing")

func writingSkill(op string, in WorkflowInput) (string, error) {
	mode := setting(in, "mode")
	kind := setting(in, "kind")
	lang := "Write feedback in Simplified Chinese."
	if in.Config["lang"] == "en" {
		lang = "Write feedback in English."
	}
	if op == "assess" {
		switch in.Mode {
		case "essay":
			return essaySkill(in, lang), nil
		case "writing_chat":
			text, _, _ := strings.Cut(skillText("writing/chat"), "CRITICAL INSTRUCTION")
			return text + "Give grammar, vocabulary and relevance feedback, together with the corrected text. " + lang, nil
		case "":
			if mode == "opinion_drill" {
				return skillText("writing/opinion_review", "{language}", lang), nil
			}
		}
		return "", nil
	}
	switch mode {
	case "lesson":
		if kind != "task1" {
			kind = "task2"
		}
		return lessonSkill(kind, in.Config["layout"] == "legacy"), nil
	case "opinion_drill":
		return opinionSkill(in)
	}
	if kind == "task1" {
		return chartSkill(in), nil
	}
	if strings.HasPrefix(in.Topic, "lesson:") {
		return lessonSkill("task2", false), nil
	}
	desc := writing.Types[setting(in, "subType")]
	if desc == "" {
		desc = writing.Types["opinion"]
	}
	category := setting(in, "topicCategory")
	subject := writing.Topics[category]
	switch category {
	case "all":
		subject = pick(writing.Areas)
	case "random":
		subject = writing.Topics[randomKey(writing.Topics)]
	}
	topic := "Follow the requested topic in the user data."
	if subject != "" {
		topic = "The topic area must be: " + subject + "."
	}
	if category == "innovation" {
		topic = "The topic area must be an original and plausible future IELTS category invented by you (not a standard textbook category)."
	}
	return skillText("writing/task2", "{selected_desc}", desc, "{topic_instruction}", topic), nil
}

// The platform draws visual material using typed data only. The old code and
// diagram fields must never be executed or embedded as provider-supplied HTML.
func chartSkill(in WorkflowInput) string {
	kind := setting(in, "subType")
	switch kind {
	case "map":
		layout := "before_after"
		if in.Config["mapScenario"] == "site_selection" {
			layout = "single"
		}
		text := skillText("writing/map_"+layout, "{environment}", "outdoor", "{scene}", "a plausible English place name",
			"{description}", "Follow the site and scenario in the question.", "{details}", "Use an accessible neighbourhood layout.", "{subject}", "See the requested topic.")
		goals, _, _ := strings.Cut(text, "TOP-LEVEL SCHEMA:")
		_, quality, _ := strings.Cut(text, "QUALITY GOALS:")
		return goals + quality + "\nUse these design principles in the simplified grid. No code or markup."
	case "flowchart":
		text, _, _ := strings.Cut(skillText("writing/flowchart"), "Return your response")
		return text + "Use a clear sequence of stages with a defined beginning and end. No code or markup."
	case "line", "pie", "bar", "horizontal", "table", "mixed":
	default:
		kind = "bar"
	}
	text := skillText("writing/chart", "{chart_type}", kind, "{subject}", "the requested topic or a realistic IELTS data set")
	text, _, _ = strings.Cut(text, "You MUST return")
	return text + " Include sufficient differences and trends for comparison. Use consistent units. No code or markup."
}

func lessonSkill(kind string, details bool) string {
	stages := []string{"part1"}
	if details {
		stages = []string{"part2", "part3"}
		if kind == "task2" {
			stages = append(stages, "part2_errors", "part2_grammar")
		}
	}
	var sections []string
	var guide string
	for _, stage := range stages {
		instruction := skillText("writing/" + kind + "_" + stage)
		if before, after, ok := strings.Cut(instruction, "=== PREFERRED VOCABULARY"); ok {
			instruction = before
			guide = "=== PREFERRED VOCABULARY" + after
		}
		instruction, _, _ = strings.Cut(instruction, "Return ONLY valid JSON")
		instruction, _, _ = strings.Cut(instruction, "Example Output Format:")
		sections = append(sections, instruction)
	}
	sections = append(sections, guide, "Use the supplied outline and viewpoint when enabled. Preserve teaching points, examples, common errors and corrections as bilingual prose inside the requested sections. No nested objects.")
	return strings.Join(sections, "\n")
}

func essaySkill(in WorkflowInput, lang string) string {
	kind := setting(in, "kind")
	if kind != "task1" && kind != "task2" {
		lower := strings.ToLower(in.Prompt)
		kind = "task2"
		if len(in.Table) > 0 || in.Config["imageBase64"] != nil || strings.Contains(lower, "task 1") || strings.Contains(lower, "150 words") || strings.Contains(lower, "小作文") {
			kind = "task1"
		}
	}
	minimum := 250
	if kind == "task1" {
		minimum = 150
	}
	words := strings.Fields(in.Answer)
	meets := "NO"
	if len(words) >= minimum {
		meets = "YES"
	}
	rule := fmt.Sprintf(skillText("writing/correction"), "Use the supplied prompt, answer and supporting material.", lang)
	guard := fmt.Sprintf(skillText("writing/word_count_guard"), len(words), minimum, meets)
	freq := map[string]int{}
	var keys []string
	for _, word := range words {
		word = strings.ToLower(strings.Trim(word, ",.!?;:'\"()[]{}“”‘’—…–-/%"))
		if word == "" {
			continue
		}
		if freq[word] == 0 {
			keys = append(keys, word)
		}
		freq[word]++
	}
	slices.SortFunc(keys, func(a, b string) int {
		if freq[a] != freq[b] {
			return freq[b] - freq[a]
		}
		return strings.Compare(a, b)
	})
	var counts []string
	for _, word := range keys[:min(10, len(keys))] {
		counts = append(counts, strconv.Itoa(freq[word]))
	}
	// Essay tokens stay in the user message, even when a repeated word resembles an instruction.
	stats := fmt.Sprintf(skillText("writing/word_frequency"), len(words), len(keys), 100*float64(len(keys))/float64(max(1, len(words))), len(counts), "counts in descending order: "+strings.Join(counts, ", "))
	return strings.Join([]string{rule, skillText("writing/" + kind + "_extra"), guard, stats}, "\n")
}

func opinionSkill(in WorkflowInput) (string, error) {
	count := number(in, "questionCount", 0, 10)
	if count == 0 {
		return "", ErrInput
	}
	var categories, scope, plan []string
	raw, _ := in.Config["categories"].([]any)
	for _, item := range raw {
		key, _ := item.(string)
		if writing.Opinions[key] == "" || slices.Contains(categories, key) {
			continue
		}
		categories = append(categories, key)
		scope = append(scope, writing.Opinions[key])
	}
	if len(categories) == 0 {
		categories = []string{"random"}
		scope = []string{"any IELTS topic"}
	}
	for i := 1; i <= count; i++ {
		key := randomKey(writing.Styles)
		plan = append(plan, fmt.Sprintf("%d. %s, style %s: %s", i, pick(categories), key, writing.Styles[key]))
	}
	text := skillText("writing/opinion", "{count}", strconv.Itoa(count), "{allowed_cats}", strings.Join(categories, ", "), "{topic_scope}", strings.Join(scope, ", "), "{style_desc}", "see plan below")
	return text + "\nGeneration plan, in order:\n" + strings.Join(plan, "\n") + "\nKeep the planned prompts in this order and serialize only their text.", nil
}

func opinionFeedback(in WorkflowInput, text string) (string, bool) {
	var data struct {
		Scores                    map[string]float64
		Overall                   *float64
		Feedback, ReferenceAnswer string
	}
	if json.Unmarshal([]byte(text), &data) != nil || data.Overall == nil || *data.Overall < 0 || *data.Overall > 9 || blank(data.Feedback) || blank(data.ReferenceAnswer) || len(strings.Fields(data.ReferenceAnswer)) > 100 {
		return "", false
	}
	for _, field := range []string{"grammar", "relevance", "vocabulary"} {
		if v, ok := data.Scores[field]; !ok || v < 0 || v > 9 {
			return "", false
		}
	}
	labels := []string{"语法", "切题度", "词汇", "综合", "参考回答"}
	if in.Config["lang"] == "en" {
		labels = []string{"Grammar", "Relevance", "Vocabulary", "Overall", "Sample answer"}
	}
	return fmt.Sprintf("**%s %g · %s %g · %s %g · %s %g**\n\n%s\n\n**%s**\n\n%s", labels[0], data.Scores["grammar"], labels[1], data.Scores["relevance"], labels[2], data.Scores["vocabulary"], labels[3], *data.Overall, data.Feedback, labels[4], data.ReferenceAnswer), true
}

var task2Scaffold = regexp.MustCompile("(?i)you should spend about 40 minutes on this task[.]?|write about the following topic:?|give reasons for your answer and include any relevant examples( from your own knowledge or experience)?[.]?|write at least 250 words[.]?")

func wrapTask2(prompt string) string {
	core := strings.TrimSpace(task2Scaffold.ReplaceAllString(prompt, ""))
	if core == "" {
		return ""
	}
	return "You should spend about 40 minutes on this task.\n\nWrite about the following topic:\n\n" + core + "\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience.\n\nWrite at least 250 words."
}
