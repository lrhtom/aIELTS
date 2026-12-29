package ielts

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
)

var reading = skillCatalog[struct {
	Topics          map[string]string
	Mixes           map[int][][]string
	Flavors         map[int]string
	Plain, Labelled string
}]("reading")

var listening = skillCatalog[struct {
	Layout    map[string]struct{ Speakers, Length string }
	Scenarios map[string]map[string]string
	Maps      map[string]struct{ Name, Instructions string }
}]("listening")

func paperSkill(in WorkflowInput) string {
	quick := in.Mode != "paper"
	count, types, kind := paperSettings(in)
	if quick {
		kind = "multiple_choice"
		count = 1
	}
	full := kind == ""
	level := setting(in, "difficulty")
	if !slices.Contains(strings.Fields("6.0 6.5 7.0 7.5 8.0 8.5"), level) {
		level = "6.5"
	}
	tone := "Use a standard academic IELTS tone."
	if in.Config["absurdMode"] == true {
		tone = "Use an absurd, playful, joke-rich tone that helps memorization. Keep content classroom-safe: no profanity, no sexual content, no harassment."
	}
	vocab, marker := "(No specific vocabulary target.)", "(No marker rule.)"
	if !full && !blank(setting(in, "customVocab")) && in.Config["useCustomVocab"] != false {
		vocab = "Incorporate as many of the target words in config.customVocab as possible. Preserve their surface forms where grammatically natural."
		marker = "Whenever you use one of the target vocabulary words (or its tense/plural variants) wrap it in double asterisks like **word**. Do NOT use asterisks for anything else."
	}
	maxWords := 4
	if in.Skill == "listening" {
		maxWords = 3
	}
	lo := number(in, "wordCountMin", 1, maxWords)
	hi := max(lo, number(in, "wordCountMax", 3, maxWords))
	limit := fmt.Sprintf("NO MORE THAN %d WORDS (between %d and %d)", hi, lo, hi)
	if lo == hi {
		limit = fmt.Sprintf("EXACTLY %d words", hi)
	}
	if hi == 1 {
		limit = "EXACTLY 1 word"
	}
	common := strings.NewReplacer("{difficulty}", level, "{tone_instruction}", tone, "{vocab_instruction}", vocab,
		"{marker_rule}", marker, "{mc_marker_rule}", marker, "{word_count_desc}", limit,
		"{answer_priority_rule}", "The first answer must be the exact wording in the transcript.")
	parts := make([]string, 0, count)
	for i := 1; i <= count; i++ {
		var text string
		if in.Skill == "reading" {
			text = readingSkill(in, kind, types, i, count)
		} else {
			text = listeningSkill(in, kind, i, count)
		}
		// Output examples in the old templates use nested dictionaries. All pages
		// now consume the same typed part, option, landmark and evidence arrays.
		text, _, _ = strings.Cut(text, "\nOutput ")
		text, _, _ = strings.Cut(text, "\nYou MUST output your response")
		if full && !quick {
			// The legacy bank and map descriptions use incompatible nested
			// keys. Preserve the pedagogical constraints and use one wire shape.
			text, _, _ = strings.Cut(text, "\nFor each sub-section in the mix")
			text, _, _ = strings.Cut(text, "\nMAP SUB-SECTION FORMAT")
		}
		if quick {
			text = strings.ReplaceAll(text, "EXACTLY 5 questions", "EXACTLY 1 question")
			text = strings.ReplaceAll(text, "exactly 5 multiple-choice questions", "exactly 1 multiple-choice question")
			text, _, _ = strings.Cut(text, "Distribute correct answers")
			text += "\nOnly one question. Follow the user's requested subject in topic."
		}
		parts = append(parts, common.Replace(text))
	}
	return strings.Join(parts, "\n\n")
}

func readingSkill(in WorkflowInput, kind string, types []string, position, count int) string {
	topic := reading.Topics[setting(in, "topic")]
	if topic == "" {
		topic = reading.Topics[in.Topic]
	}
	if topic == "" {
		topic = reading.Topics[randomKey(reading.Topics)]
	}
	if in.Mode != "paper" {
		topic = "Use the supplied topic."
	}
	mode, allowed, ng := "normal", "True / False / Not Given", ", and at least one Not Given"
	if in.Config["judgementMode"] == "easy" {
		mode, allowed, ng = "easy", "True / False", ""
	}
	mix := ""
	if count == 1 {
		position = number(in, "passageNum", 1, 3)
	}
	total := 13
	if position == 3 {
		total = 14
	}
	selected := []string{kind}
	if kind == "" {
		kind = "full"
		selected = types
		if len(types) > 3 {
			selected = pick(reading.Mixes[position])
		}
		var plan []string
		for i, t := range selected {
			size := total / len(selected)
			if i < total%len(selected) {
				size++
			}
			plan = append(plan, fmt.Sprintf("%d %s", size, t))
		}
		mix = strings.Join(plan, ", ")
	}
	paragraph := reading.Plain
	if slices.Contains(selected, "matching_headings") || slices.Contains(selected, "matching_info") {
		paragraph = reading.Labelled
	}
	return skillText("reading/"+kind, "{topic_instruction}", topic, "{paragraph_rule}", paragraph,
		"{tfng_allowed}", allowed, "{ng_required}", ng, "{judgement_mode}", mode,
		"{passage_num}", strconv.Itoa(position), "{passage_flavor}", reading.Flavors[position],
		"{question_mix_desc}", mix, "{total_questions}", strconv.Itoa(total))
}

func listeningSkill(in WorkflowInput, kind string, position, count int) string {
	full := kind == ""
	if count == 1 {
		position = number(in, "sectionNum", 1, 4)
	}
	if kind == "map" {
		position = 2
	}
	section := strconv.Itoa(position)
	key := setting(in, "scenario")
	if full {
		kind = "section" + section
		key = setting(in, "scenarioS"+section)
		if count == 1 && key == "" {
			key = setting(in, "scenario")
		}
	}
	scenarios := listening.Scenarios["s"+section]
	if scenarios[key] == "" {
		key = randomKey(scenarios)
	}
	scenario := scenarios[key]
	if in.Mode != "paper" {
		scenario = "Use the supplied topic."
	}
	layout := listening.Layout[kind]
	subtype := listening.Maps[randomKey(listening.Maps)]
	text := skillText("listening/"+kind, "{scenario_instruction}", scenario, "{speakers_desc}", layout.Speakers,
		"{length_desc}", layout.Length+" words", "{map_subtype}", subtype.Name, "{subtype_instructions}", subtype.Instructions)
	if !strings.Contains(text, "SCENARIO:") {
		text = "SCENARIO: " + scenario + "\n" + text
	}
	text = strings.ReplaceAll(text, "put the CORRECT option first in each options list (frontend will shuffle)", "vary correct option positions")
	text = strings.ReplaceAll(text, "correct option MUST be listed FIRST", "vary correct option positions")
	if kind == "multiple_choice" {
		text = strings.ReplaceAll(text, "The VERY FIRST option in the \"options\" array (index 0) MUST ALWAYS BE THE CORRECT ANSWER.", "Randomize the position of the correct option.")
		text = strings.ReplaceAll(text, "Our system will shuffle them automatically later. ", "")
	}
	return text
}
