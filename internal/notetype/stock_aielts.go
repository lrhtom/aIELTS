package notetype

// The aIELTS stock note types are the ten note types the data migration creates
// from today's ten card kinds. They are not Anki's stock note types: aIELTS's
// kinds have their own fields and their own answer controls, so
// OriginalStockKind stays nil and AnkiOrigin is nil. The only thing borrowed
// from Anki is the shape of a normal note type (one card per template) and the
// cloze note type's single template.
//
// Field ids equal today's field names. The old model addressed fields by name,
// so keeping the name as the id means the migration only has to add the id to
// the field map and the converted values keep the keys they had. A rename after
// the migration never changes the id, which is what makes the id stable.
//
// source_url and extra are deliberately absent: the new model moves them to
// notes.source_url and notes.extra_json, so they are not note-type fields.

// AIELTSStock is one aIELTS stock note type: the kind it replaces and the note
// type configuration created for it. The answer control is part of the
// template's Answer spec, so a caller reads it from Config rather than from a
// second field that could drift.
type AIELTSStock struct {
	// Kind is the kind value today's notes carry in notes.kind.
	Kind string
	// Name is the note type name written to note_types.name.
	Name string
	// Config is the note type configuration written to note_types.config_json.
	Config Config
}

// aieltsLaTeXPre and aieltsLaTeXPost are Anki's default LaTeX document
// wrapper. They are carried because the note type model exposes them to the
// renderer; today's browser-side MathJax path never used them, so their only
// role in the migrated data is to give a future LaTeX renderer the same
// defaults Anki ships.
const (
	aieltsLaTeXPre  = "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n"
	aieltsLaTeXPost = "\\end{document}"
)

// aieltsField builds one field with the display defaults Anki's stock note
// types use. The id and the name are the same value: today's field name.
func aieltsField(id string) Field {
	return Field{ID: id, Name: id, Font: "Arial", FontSize: 20}
}

// aieltsPlainTextField builds a field whose value is machine syntax rather than
// user-visible rich text. PlainText tells the editor not to render the value as
// HTML and tells the migration not to parse it as Markdown, so characters such
// as *, _ and backticks keep their literal meaning.
func aieltsPlainTextField(id string) Field {
	field := aieltsField(id)
	field.PlainText = true
	return field
}

// aieltsAnswer builds an answer spec that binds the named roles to the fields
// of the same name. A role with no matching today's field is left unbound.
func aieltsAnswer(control string, roles ...string) *AnswerSpec {
	bindings := make(map[string]string, len(roles))
	for _, role := range roles {
		bindings[role] = role
	}
	return &AnswerSpec{Control: control, Bindings: bindings}
}

// aieltsConfig assembles a stock config. Every stock type shares DefaultCSS, the
// LaTeX wrapper and the first field as the sort field, so the migration output is
// predictable and every kind starts from the same baseline before the deck editor
// customises it.
func aieltsConfig(kind Kind, fields []Field, templates []Template) Config {
	return Config{
		Kind:        kind,
		Fields:      fields,
		Templates:   templates,
		CSS:         DefaultCSS,
		SortFieldID: fields[0].ID,
		LaTeXPre:    aieltsLaTeXPre,
		LaTeXPost:   aieltsLaTeXPost,
	}
}

// AIELTSStockConfigs returns the ten aIELTS stock note types in a fixed order.
//
// The order is the order of today's kinds in the backlog table, not a map
// order, so a migration creates the same note types in the same sequence on
// every run and a test can compare the whole slice.
func AIELTSStockConfigs() []AIELTSStock {
	return []AIELTSStock{
		aieltsBasicStock(),
		aieltsBasicBothStock(),
		aieltsClozeStock(),
		aieltsTypedStock(),
		aieltsNumericStock(),
		aieltsChoiceSingleStock(),
		aieltsChoiceMultiStock(),
		aieltsTrueFalseStock(),
		aieltsListStock(),
		aieltsShortAnswerStock(),
	}
}

// AIELTSStockByKind returns the stock definition for one of today's kinds.
func AIELTSStockByKind(kind string) (AIELTSStock, bool) {
	for _, stock := range AIELTSStockConfigs() {
		if stock.Kind == kind {
			return stock, true
		}
	}
	return AIELTSStock{}, false
}

// migrationAnswerSides holds, per kind and template id, the answer template the
// note migration writes instead of the creation definition's. These are the
// answer sides the old engine rendered at the switch-over: the migration
// promises that a converted card reads as it did before, so a later change to a
// creation definition must not reach the data it converts.
var migrationAnswerSides = map[string]map[string]string{
	"basic":      {"forward": "{{back}}"},
	"basic_both": {"forward": "{{back}}", "reverse": "{{front}}"},
}

// AIELTSMigrationStockByKind returns the stock definition the note migration
// converts one of the old kinds with: the creation definition, with the answer
// templates of migrationAnswerSides where it differs.
func AIELTSMigrationStockByKind(kind string) (AIELTSStock, bool) {
	stock, ok := AIELTSStockByKind(kind)
	if !ok {
		return stock, false
	}
	// Every call builds a fresh config, so rewriting its templates touches no other caller's value.
	for i := range stock.Config.Templates {
		if answer, frozen := migrationAnswerSides[kind][stock.Config.Templates[i].ID]; frozen {
			stock.Config.Templates[i].AFormat = answer
		}
	}
	return stock, true
}

// AIELTSStockKindFor reports which aIELTS stock kind a config matches, or the
// empty string when it matches none.
//
// The match is the note type's kind, its field-id sequence and its template-id
// sequence. Those are the parts that decide what a note of this type can hold
// and which cards it generates, so a config that matches them is the stock type
// for every practical purpose. The transitional server payload still speaks the
// old kind names, and this is the only place that derives one from a config.
func AIELTSStockKindFor(cfg Config) string {
	for _, stock := range AIELTSStockConfigs() {
		if sameStockShape(stock.Config, cfg) {
			return stock.Kind
		}
	}
	return ""
}

// sameStockShape compares the structural parts of two configs: kind, field ids
// in order and template ids in order.
func sameStockShape(a, b Config) bool {
	if a.Kind != b.Kind || len(a.Fields) != len(b.Fields) || len(a.Templates) != len(b.Templates) {
		return false
	}
	for i, field := range a.Fields {
		other := b.Fields[i]
		if IsMetadataField(field.Name) && IsMetadataField(other.Name) &&
			IsMetadataField(field.ID) && IsMetadataField(other.ID) {
			continue
		}
		if field.ID != other.ID {
			return false
		}
	}
	for i, template := range a.Templates {
		if template.ID != b.Templates[i].ID {
			return false
		}
	}
	return true
}

// aieltsAnswerSide is the answer template of the basic types: the question face
// again, the divider and then the answer field. It is the answer side of Anki's
// Basic, so a deck that uses aIELTS's basic type renders like Anki's. The review
// page shows such an answer side alone instead of below the question, and it
// scrolls to the divider when the card is flipped.
func aieltsAnswerSide(field string) string {
	return "{{FrontSide}}\n\n<hr id=answer>\n\n{{" + field + "}}"
}

// aieltsBasicStock is today's basic card: front on the question side, back on
// the answer side.
func aieltsBasicStock() AIELTSStock {
	return AIELTSStock{
		Kind: "basic",
		Name: "Basic",
		Config: aieltsConfig(KindNormal,
			[]Field{aieltsField("front"), aieltsField("back")},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{front}}",
				AFormat: aieltsAnswerSide("back"),
			}},
		),
	}
}

// aieltsBasicBothStock is today's basic_both card. The two templates keep the
// template ids the old cards already carry (forward and reverse). The reverse
// back template is the front field because the reverse card asks the back and
// answers with the front.
func aieltsBasicBothStock() AIELTSStock {
	return AIELTSStock{
		Kind: "basic_both",
		Name: "Basic (both directions)",
		Config: aieltsConfig(KindNormal,
			[]Field{aieltsField("front"), aieltsField("back")},
			[]Template{
				{
					ID:      "forward",
					Name:    "Card 1",
					QFormat: "{{front}}",
					AFormat: aieltsAnswerSide("back"),
				},
				{
					ID:      "reverse",
					Name:    "Card 2",
					QFormat: "{{back}}",
					AFormat: aieltsAnswerSide("front"),
				},
			},
		),
	}
}

// aieltsClozeStock is today's cloze card. The front masks the card's cloze
// number and then renders the blank inputs; the back is the full text with the
// active deletion revealed, which is exactly what the old cloze renderer
// produced. The answer spec binds the cloze control to the text field, and the
// card ordinal is the cloze number, so the control knows which blank it owns.
//
// The back template carries no {{type:}} placeholder: the revealed text is the
// whole answer face, and the cloze control's per-blank breakdown would repeat
// that text as a list. The front still has exactly one type placeholder, which
// is what note type validation requires.
func aieltsClozeStock() AIELTSStock {
	return AIELTSStock{
		Kind: "cloze",
		Name: "Cloze",
		Config: aieltsConfig(KindCloze,
			// The cloze control reads the accepted alternative wordings from the shared
			// metadata field, so the stock definition carries it like any created type does.
			[]Field{aieltsField("text"), newMetadataField(MetadataFieldName)},
			[]Template{{
				ID:      "cloze",
				Name:    "Cloze",
				QFormat: "{{cloze:text}}{{type:cloze:text}}",
				AFormat: "{{cloze:text}}",
				Answer:  aieltsAnswer("cloze_blanks", "text"),
			}},
		),
	}
}

// aieltsTypedStock is today's typed card. The text control reads the canonical
// answer plus the accepted wordings, the two comparison flags and the optional
// regular expression. The regex field is real in today's grading path even
// though the old editor's field table omitted it, so it has to be a field here:
// dropping it would turn a regex answer into a literal comparison.
func aieltsTypedStock() AIELTSStock {
	return AIELTSStock{
		Kind: "typed",
		Name: "Typed answer",
		Config: aieltsConfig(KindNormal,
			[]Field{
				aieltsField("prompt"),
				aieltsField("answer"),
				aieltsField("accept"),
				aieltsField("ignore_case"),
				aieltsField("ignore_whitespace"),
				// The regex is machine syntax: PlainText keeps it out of the
				// HTML renderer and out of the Markdown migration pass.
				aieltsPlainTextField("regex"),
			},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{prompt}}{{type:answer}}",
				AFormat: "{{type:answer}}",
				Answer: aieltsAnswer("text", "answer", "accept", "ignore_case",
					"ignore_whitespace", "regex"),
			}},
		),
	}
}

// aieltsNumericStock is today's numeric card. The numeric control reads the
// value, the two tolerances and the unit.
func aieltsNumericStock() AIELTSStock {
	return AIELTSStock{
		Kind: "numeric",
		Name: "Numeric answer",
		Config: aieltsConfig(KindNormal,
			[]Field{
				aieltsField("prompt"),
				aieltsField("value"),
				aieltsField("unit"),
				aieltsField("tolerance_absolute"),
				aieltsField("tolerance_relative"),
			},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{prompt}}{{type:value}}",
				AFormat: "{{type:value}}",
				Answer: aieltsAnswer("numeric", "value", "tolerance_absolute",
					"tolerance_relative", "unit"),
			}},
		),
	}
}

// aieltsChoiceSingleStock is today's single-choice card. The front renders the
// question and then one radio input per option at the type placeholder; the
// back renders the correct option's text.
func aieltsChoiceSingleStock() AIELTSStock {
	return AIELTSStock{
		Kind: "choice_single",
		Name: "Single choice",
		Config: aieltsConfig(KindNormal,
			[]Field{
				aieltsField("question"),
				aieltsField("options"),
				aieltsField("answer"),
			},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{question}}{{type:options}}",
				AFormat: "{{type:options}}",
				Answer:  aieltsAnswer("choice_single", "options", "answer"),
			}},
		),
	}
}

// aieltsChoiceMultiStock is today's multiple-choice card. The front renders one
// checkbox per option; the back lists the correct options in the display order
// the learner saw, which is what the old back did.
func aieltsChoiceMultiStock() AIELTSStock {
	return AIELTSStock{
		Kind: "choice_multi",
		Name: "Multiple choice",
		Config: aieltsConfig(KindNormal,
			[]Field{
				aieltsField("question"),
				aieltsField("options"),
				aieltsField("answers"),
			},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{question}}{{type:options}}",
				AFormat: "{{type:options}}",
				Answer:  aieltsAnswer("choice_multi", "options", "answers"),
			}},
		),
	}
}

// aieltsTrueFalseStock is today's true/false card. The control renders the two
// radio inputs on the front and the correct boolean on the back.
func aieltsTrueFalseStock() AIELTSStock {
	return AIELTSStock{
		Kind: "true_false",
		Name: "True / false",
		Config: aieltsConfig(KindNormal,
			[]Field{
				aieltsField("statement"),
				aieltsField("answer"),
			},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{statement}}{{type:answer}}",
				AFormat: "{{type:answer}}",
				Answer:  aieltsAnswer("true_false", "answer"),
			}},
		),
	}
}

// aieltsListStock is today's list card. The control renders one input per item
// and lists the items on the back, numbered when ordered is true.
func aieltsListStock() AIELTSStock {
	return AIELTSStock{
		Kind: "list",
		Name: "List",
		Config: aieltsConfig(KindNormal,
			[]Field{
				aieltsField("prompt"),
				aieltsField("items"),
				aieltsField("ordered"),
			},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{prompt}}{{type:items}}",
				AFormat: "{{type:items}}",
				Answer:  aieltsAnswer("list", "items", "ordered"),
			}},
		),
	}
}

// aieltsShortAnswerStock is today's short-answer card. The control renders a
// free-form text area on the front and the optional reference answer on the
// back; grading stays self-assessed, as it was before.
func aieltsShortAnswerStock() AIELTSStock {
	return AIELTSStock{
		Kind: "short_answer",
		Name: "Short answer",
		Config: aieltsConfig(KindNormal,
			[]Field{
				aieltsField("prompt"),
				aieltsField("reference"),
			},
			[]Template{{
				ID:      "forward",
				Name:    "Card 1",
				QFormat: "{{prompt}}{{type:reference}}",
				AFormat: "{{type:reference}}",
				Answer:  aieltsAnswer("short_answer", "reference"),
			}},
		),
	}
}
