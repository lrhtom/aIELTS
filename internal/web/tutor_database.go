package web

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
	"gorm.io/gorm"
)

// Only the authenticated socket constructs this capability. The model never
// receives a database handle, account selector, table, column or SQL fragment.
type tutorDatabase struct {
	server          *Server
	owner           uint64
	thread, request string
	active          func() bool
}

type learningEdit struct {
	Action string `json:"action"`
	Text   string `json:"text"`
}

func approvedEdits(p ielts.TutorReply) ([]learningEdit, error) {
	if !p.NeedsApproval() || p.Action == ielts.TutorWorkflow || p.Action == ielts.TutorSearch {
		return nil, errTutorDenied
	}
	edits := []learningEdit{{p.ApprovalAction(), p.Text}}
	if p.Operation == "batch" {
		if p.Action != ielts.TutorApproval || json.Unmarshal([]byte(p.Text), &edits) != nil || len(edits) < 2 || len(edits) > ielts.MaxTutorCalls {
			return nil, errTutorDenied
		}
	}
	for _, edit := range edits {
		if _, ok := learningMutations[edit.Action]; !ok || strings.TrimSpace(edit.Text) == "" {
			return nil, errTutorDenied
		}
	}
	return edits, nil
}

// Record the receipt and the learning document in the same transaction.
// An ambiguous commit or CAS retry cannot apply a change a second time.
func (d tutorDatabase) apply(ctx context.Context, p ielts.TutorReply) error {
	edits, err := approvedEdits(p)
	if err != nil {
		return err
	}
	if d.owner == 0 || d.thread == "" || d.request == "" || !d.active() {
		return errTutorDenied
	}
	key, _ := json.Marshal([]any{d.thread, d.request, edits})
	receipt := fmt.Sprintf("tutor-edit:%x", sha256.Sum256(key))
	s := d.server
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		proof, e := store.LoadStudy(ctx, tx, s.secrets, d.owner, receipt)
		if e != nil || proof.Revision != 0 {
			return e
		}
		user, e := store.NewUserStore(tx).ByID(ctx, d.owner)
		if e != nil || user.Status != store.StatusActive {
			return errTutorDenied
		}
		doc, e := store.LoadStudy(ctx, tx, s.secrets, d.owner, "learning")
		if e != nil {
			return e
		}
		next, e := editLearning(doc.Data, edits, user.Role == store.RoleAdmin, time.Now())
		if e != nil {
			return e
		}
		doc.Data = next
		if e = store.SaveStudy(ctx, tx, s.secrets, doc); e != nil {
			return e
		}
		proof.Data = []byte("true")
		if e = store.SaveStudy(ctx, tx, s.secrets, proof); e != nil {
			return e
		}
		return tx.Where("user_id=? AND name LIKE ? AND updated_at < ?", d.owner, "tutor-edit:%", time.Now().Add(-48*time.Hour)).Delete(&store.StudyDocument{}).Error
	})
}

type learningRecord = map[string]any
type learningMutation struct {
	collection string
	change     func([]any, string, int64) ([]any, error)
}

// Each handler sees exactly one collection. Unknown properties in the
// document and on updated records survive the write, including large numbers.
var learningMutations = map[string]learningMutation{
	"study.save_note":         {"notes", prependUnique},
	"study.save_memory":       {"memories", prependUnique},
	"study.create_todo":       {"tasks", addTodo},
	"study.update_todo":       {"tasks", changeTodo},
	"study.schedule_review":   {"tasks", addReview},
	"study.draft_plan":        {"plans", addPlan},
	"study.update_study_plan": {"plans", changePlan},
	"study.add_vocabulary":    {"words", addVocabulary},
	"study.create_flashcards": {"customDecks", addCards},
	"study.add_to_mistakes":   {"notebooks", addMistakes},
	"study.save_word":         {"words", addLegacyWord},
	"study.draft_card":        {"customDecks", addLegacyCard},
}

func editLearning(raw []byte, edits []learningEdit, admin bool, now time.Time) ([]byte, error) {
	doc := map[string]json.RawMessage{}
	if len(raw) > 0 && (json.Unmarshal(raw, &doc) != nil || doc == nil) {
		return nil, ielts.ErrInput
	}
	for _, edit := range edits {
		handler, ok := learningMutations[edit.Action]
		if !ok {
			return nil, errTutorDenied
		}
		var entries []any
		if field, ok := doc[handler.collection]; ok {
			decoder := json.NewDecoder(bytes.NewReader(field))
			decoder.UseNumber()
			if decoder.Decode(&entries) != nil || entries == nil {
				return nil, ielts.ErrInput
			}
		}
		updated, err := handler.change(entries, edit.Text, now.UnixMilli())
		if err != nil {
			return nil, err
		}
		doc[handler.collection], err = json.Marshal(updated)
		if err != nil {
			return nil, err
		}
	}
	out, err := json.Marshal(doc)
	if err != nil || len(out) > 12<<20 {
		return nil, errTutorStorage
	}
	if !validStudyChange(raw, out, admin, now) {
		return nil, ielts.ErrInput
	}
	return out, nil
}

var fullPlanRequest = regexp.MustCompile("(?i)评价|分析|评估|全部|完整|详细|看完|所有|逐[个条一]|review|evaluat|analy[sz]|entire|detail|in full|all (words|entries)")

type learningProjection func([]byte, bool) ([]string, error)

var learningQueries = map[string]learningProjection{
	"get_study_plan": projectPlans,
	"get_todos":      projectTodos,
	"get_notes":      projectNotes,
	"get_vocabulary": projectWords,
	"search_memory": func(raw []byte, _ bool) ([]string, error) {
		var data struct{ Memories []string }
		err := json.Unmarshal(raw, &data)
		return data.Memories, err
	},
}

func (d tutorDatabase) lookup(ctx context.Context, p ielts.TutorReply) (tutorRows, error) {
	return d.query(ctx, p, false)
}
func (d tutorDatabase) query(ctx context.Context, p ielts.TutorReply, full bool) (tutorRows, error) {
	project, ok := learningQueries[p.Operation]
	if !ok || !p.LocalRead() || !d.active() {
		return tutorRows{}, errTutorDenied
	}
	doc, err := store.LoadStudy(ctx, d.server.db, d.server.secrets, d.owner, "learning")
	if err != nil {
		return tutorRows{}, err
	}
	result := tutorRows{Rows: []string{}}
	if doc.Revision == 0 {
		return result, nil
	}
	rows, err := project(doc.Data, full)
	if err != nil {
		return tutorRows{}, errTutorInvalidResult
	}
	query := strings.ToLower(strings.TrimSpace(p.Text))
	remaining := 24000
	if full && p.Operation == "get_study_plan" {
		remaining = 128000
	}
	for _, row := range rows {
		label := row
		if p.Operation == "get_study_plan" {
			label, _, _ = strings.Cut(row, " · Studied today ")
		}
		if !strings.Contains(strings.ToLower(label), query) {
			continue
		}
		if len(result.Rows) >= 15 || remaining == 0 {
			result.Truncated = true
			break
		}
		if len(row) > remaining {
			for remaining > 0 && !utf8.RuneStart(row[remaining]) {
				remaining--
			}
			if remaining > 0 {
				result.Rows = append(result.Rows, row[:remaining])
			}
			result.Truncated = true
			break
		}
		result.Rows = append(result.Rows, row)
		remaining -= len(row)
	}
	return result, nil
}

func projectTodos(raw []byte, _ bool) ([]string, error) {
	var data struct {
		Tasks []struct {
			Text string
			Done bool
		}
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, err
	}
	var rows []string
	for _, task := range data.Tasks {
		mark := "○ "
		if task.Done {
			mark = "✓ "
		}
		rows = append(rows, mark+task.Text)
	}
	return rows, nil
}
func projectNotes(raw []byte, _ bool) ([]string, error) {
	var data struct {
		Notes         []string
		MarkdownNotes []struct{ Title, Content string }
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, err
	}
	var rows []string
	for _, note := range data.MarkdownNotes {
		rows = append(rows, note.Title+"\n"+note.Content)
	}
	return append(rows, data.Notes...), nil
}
func projectWords(raw []byte, _ bool) ([]string, error) {
	var data struct {
		Words     []struct{ Term, Meaning string }
		Notebooks []struct {
			Entries []struct {
				Word, CustomMeaning string
				MasteryLevel        int
			}
		}
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, err
	}
	var rows []string
	for _, book := range data.Notebooks {
		for _, word := range book.Entries {
			rows = append(rows, fmt.Sprintf("%s · %s · mastery %d", word.Word, word.CustomMeaning, word.MasteryLevel))
		}
	}
	for _, word := range data.Words {
		rows = append(rows, word.Term+" · "+word.Meaning)
	}
	return rows, nil
}

// Read only fields needed for coaching. Never include private record IDs,
// user settings, media references, arbitrary properties or unrelated drafts.
func projectPlans(raw []byte, full bool) ([]string, error) {
	var data struct {
		Plans []struct {
			Name, LockedDay, StudyMode string
			DailyCount                 int
			StudiedTodayIDs            []string
			Words                      []struct {
				ID, Word, Meaning, Example string
				FSRS                       struct {
					Reps, Lapses int
					DueAt        int64
				}
			}
			ArticleTitle, ArticleText, StoryTitle, StoryText string
		}
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, err
	}
	now := time.Now()
	today := now.In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)
	var rows []string
	for _, plan := range data.Plans {
		studied := map[string]bool{}
		if plan.LockedDay == today {
			for _, id := range plan.StudiedTodayIDs {
				studied[id] = true
			}
		}
		var done, reviewed, due, missing int
		unique := map[string]bool{}
		var terms, details []string
		for i, word := range plan.Words {
			if studied[word.ID] {
				done++
				delete(studied, word.ID)
			}
			if word.FSRS.Reps > 0 {
				reviewed++
				if word.FSRS.DueAt <= now.UnixMilli() {
					due++
				}
			}
			if full {
				unique[strings.ToLower(strings.TrimSpace(word.Word))] = true
				if strings.TrimSpace(word.Meaning) == "" {
					missing++
				}
				terms = append(terms, word.Word)
				details = append(details, fmt.Sprintf("%d|%s|%s|%d|%d", i+1, word.Meaning, word.Example, word.FSRS.Reps, word.FSRS.Lapses))
			}
		}
		row := fmt.Sprintf("%s · Studied today %d · Daily goal %d · Words %d · Reviewed %d · Due %d · %s", plan.Name, done, plan.DailyCount, len(plan.Words), reviewed, due, plan.StudyMode)
		if full {
			quality := fmt.Sprintf("Duplicates %d · Missing definitions %d", len(plan.Words)-len(unique), missing)
			row = strings.Join([]string{row, quality, strings.Join(terms, ", "), "Index|Meaning|Example|Reviews|Lapses", strings.Join(details, "\n"), plan.ArticleTitle, plan.ArticleText, plan.StoryTitle, plan.StoryText}, "\n")
		}
		rows = append(rows, row)
	}
	return rows, nil
}
