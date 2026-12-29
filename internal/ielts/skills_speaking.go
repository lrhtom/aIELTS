package ielts

import (
	"strconv"
	"strings"
)

var speaking = skillCatalog[struct {
	Modifiers map[string]string
	Labels    map[string]map[string]string
}]("speaking")

func oralQuestionCount(in WorkflowInput) int {
	switch in.Config["mode"] {
	case "part1":
		return 10
	case "part2":
		return 1
	case "part3":
		return 6
	}
	return 0
}

func realism(in WorkflowInput) string {
	values, _ := in.Config["modifiers"].(map[string]any)
	var rules []string
	for _, name := range []string{"accent", "crosstalk", "noise", "audioquality", "smalltalk"} {
		options, ok := values[name].([]any)
		if !ok {
			continue
		}
		var labels []string
		for _, option := range options {
			key, _ := option.(string)
			if label := speaking.Labels[name][key]; label != "" {
				labels = append(labels, label)
			}
		}
		rule := speaking.Modifiers[name]
		if len(labels) > 0 {
			rule += ". Specifically: " + strings.Join(labels, "; ")
		}
		rules = append(rules, rule+".")
	}
	if len(rules) == 0 {
		return ""
	}
	return "\nREALISM MODIFIERS: Keep the conversation intelligible. These affect ONLY your own speech/behaviour, NOT how fairly you score the learner.\n" + strings.Join(rules, "\n")
}

func speakingSkill(op string, in WorkflowInput) (string, error) {
	if op == "generate" {
		mode := setting(in, "mode")
		if n := oralQuestionCount(in); n > 0 {
			if _, present := in.Config["questionCount"]; present && number(in, "questionCount", 0, n) != n {
				return "", ErrInput
			}
			return skillText("speaking/" + mode), nil
		}
		switch mode {
		case "scenario_check":
			check, _, _ := strings.Cut(skillText("speaking/scenario_check"), "Output ONLY")
			opening, _, _ := strings.Cut(skillText("speaking/opening"), "Reply in English")
			return check + " If and only if allowed: " + opening + realism(in), nil
		case "scenario":
			scenario, _, _ := strings.Cut(skillText("speaking/scenario"), "Also provide")
			return scenario + " Avoid repeating previous situations. Use prompt for the scenario description.", nil
		case "chat":
			kind := "chat"
			if words, _ := in.Config["targetWords"].([]any); len(words) > 0 {
				kind = "chat_vocab"
			}
			if !blank(setting(in, "scenario")) {
				kind = "scenario_chat"
			}
			text, _, _ := strings.Cut(skillText("speaking/"+kind), "CRITICAL INSTRUCTION")
			return text + realism(in) + " Adapt config.nextQuestion to the answer when present. Keep the next topic intact.", nil
		}
		question, _, _ := strings.Cut(skillText("speaking/part2"), "Return strict")
		return question + " Ask one question about the supplied topic in the requested Part, using cue bullets for Part 2.", nil
	}
	if in.Mode != "oral" {
		return "", nil
	}
	part := setting(in, "part")
	if part == "full" {
		return skillText("speaking/summary23", "{part}", "Parts 1, 2 and 3"), nil
	}
	label := "Part 2"
	if part == "part3" {
		label = "Part 3"
	}
	if part == "" {
		label = "speaking"
	}
	if in.Config["summary"] == true || strings.HasPrefix(in.Prompt, "#1 ") {
		if part == "part1" {
			return skillText("speaking/summary1"), nil
		}
		return skillText("speaking/summary23", "{part}", label), nil
	}
	duration := "unavailable (do not judge timing)"
	if raw, _ := in.Config["recordedSeconds"].([]any); len(raw) == 1 {
		row, _ := raw[0].(map[string]any)
		if seconds, ok := row["seconds"].(float64); ok && seconds > 0 && seconds <= 3600 {
			duration = strconv.Itoa(int(seconds))
		}
	}
	name := "review23"
	if part == "part1" {
		name = "review1"
	}
	return skillText("speaking/"+name, "{part}", label, "{words}", strconv.Itoa(len(strings.Fields(in.Answer))), "{duration}", duration), nil
}
