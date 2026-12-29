package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
	"gorm.io/gorm"
)

const mockOperation = "generate_mock_sets"

var mockQuantity = regexp.MustCompile(`(?i)([0-9]+|[一二两三四五六七八九十]+)\s*(?:套|份|sets?\b|(?:ielts\s+)?mock\s+(?:exams?|tests?)\b)`)
var mockIntent = regexp.MustCompile(`(?i)创建|生成|出题|出[一二两三四五六七八九十0-9]|做[一二两三四五六七八九十0-9]|帮我出|给我|准备|安排|\b(?:create|make|generate|prepare)\b`)
var mockScope = regexp.MustCompile(`(?i)模考|模拟考|模拟卷|模拟试|听说读写|听读写说|四科|全科|mock\s+(?:exams?|tests?)|full\s+(?:ielts|tests?)`)

// Only bypass the model for a plain exam order. A composite sentence
// must reach the agent even if it contains an explicit exam quantity.
var simpleExamOrder = regexp.MustCompile(`(?i)^(?:(?:请|帮我|给我|你|一下|创建|生成|出|做|准备|安排|雅思|完整|全套|模拟考试|模拟卷|模拟试题|模考|听说读写|听读写说|四科|全科|套|份|题|试卷|[0-9一二两三四五六七八九十]|[ +，,。！!])|(?:please|create|make|generate|prepare|ielts|sets?|full|complete|mock|tests?|exams?))+$`)

// Only an explicit, bounded learner request may propose this fixed sequence.
// This does not authorize any provider work. A separate approval is mandatory.
func requestedMockSets(question string) int {
	// The starter conversation prefixes a lesson before the learner's question.
	if i := strings.LastIndexByte(question, '\n'); i >= 0 {
		question = strings.TrimSpace(question[i+1:])
	}
	if len(question) > 600 || strings.ContainsAny(question, "\r\n") || !mockIntent.MatchString(question) || !mockScope.MatchString(question) {
		return 0
	}
	for _, negation := range []string{"不要", "别生成", "取消", "不生成", "do not", "don't", "instead of"} {
		if strings.Contains(strings.ToLower(question), negation) {
			return 0
		}
	}
	matches := mockQuantity.FindAllStringSubmatch(question, -1)
	if len(matches) != 1 {
		return 0
	}
	label := matches[0][1]
	count, err := strconv.Atoi(label)
	if err != nil {
		for i, value := range []string{"一", "二", "三", "四", "五", "六", "七", "八", "九", "十"} {
			if label == value || label == "两" && i == 1 {
				count = i + 1
				break
			}
		}
	}
	if count < 1 || count > ielts.MaxTutorCalls {
		return 0
	}
	return count
}

var mockStages = []string{"听力 · 40 题", "阅读 · 40 题", "写作 · Task 1", "写作 · Task 2", "口语 · Part 1", "口语 · Part 2", "口语 · Part 3", "组卷并保存"}

func mockProposal(n int) ielts.TutorReply {
	calls := n * 12
	preview := fmt.Sprintf("%d 套完整雅思模考 · 共 %d 次生成，可能产生费用。\n每套包含听力 4 部分 40 题、阅读 3 篇 40 题、写作 Task 1 和 Task 2、口语 10 + 1 + 6 题。每套完成后自动存入模拟考试。\n%d complete IELTS mock exams · %d generation requests. Charges may apply.", n, calls, n, calls)
	return ielts.TutorReply{Action: ielts.TutorApproval, Operation: mockOperation, Text: preview}
}

func setupMockSets(box *store.TutorMailbox, count int) {
	box.MockParts = nil
	task := box.Current
	task.MockSets = count
	for i := 1; i <= count; i++ {
		for _, name := range mockStages {
			task.Steps = append(task.Steps, fmt.Sprintf("第 %d 套 · %s", i, name))
		}
	}
}

func mockInput(index, stage int) ielts.WorkflowInput {
	topics := []string{"education", "environment", "technology", "health", "transport", "work", "travel", "culture", "science", "cities"}
	charts := []string{"table", "bar", "line", "table", "bar"}
	essays := []string{"opinion_agree", "opinion_discuss", "opinion_advantages", "report", "mixed"}
	topic := topics[index%len(topics)]
	cfg := map[string]any{"difficulty": "6.5", "setNumber": index + 1}
	in := ielts.WorkflowInput{Topic: topic, Config: cfg}
	switch stage {
	case 0, 1:
		in.Skill = []string{"listening", "reading"}[stage]
		in.Mode = "paper"
		cfg["mode"], cfg["fullScope"] = "full", "all"
		cfg["wordCountMin"], cfg["wordCountMax"] = 1, 3
		cfg["topic"] = topic
		if stage == 0 {
			for i := 1; i <= 4; i++ {
				cfg[fmt.Sprint("scenarioS", i)] = "random"
			}
		}
	case 2, 3:
		in.Skill = "writing"
		cfg["mode"] = "exercise"
		cfg["kind"], cfg["subType"] = "task1", charts[index%len(charts)]
		if stage == 3 {
			cfg["kind"], cfg["subType"] = "task2", essays[index%len(essays)]
			cfg["topicCategory"] = "all"
		}
	case 4, 5, 6:
		in.Skill = "speaking"
		cfg["mode"] = fmt.Sprint("part", stage-3)
		cfg["questionCount"] = []int{10, 1, 6}[stage-4]
	}
	return in
}

// Each paid step reuses the website Workflow implementation, with a unique
// receipt slot scoped to this approved task, set, and section.
func (s *Server) generateMockPart(ctx context.Context, box *store.TutorMailbox, model ielts.Model, callID string, settle func(int64)) string {
	task := box.Current
	index, stage := task.SavedSets, len(box.MockParts)
	in := mockInput(index, stage)
	// A legacy checkpoint can already have the listening paper.
	paired := stage == 0
	if paired {
		in = pairedPapers(in, mockInput(index, 1))
	}
	slot := fmt.Sprintf("tutor-%s-%d-%d", task.ID, index, stage)
	job, err := s.claimWorkflow(ctx, box.UserID, "generate", model, in, slot, func([]ielts.PaperPart) bool { return s.taskLeaseValid(ctx, box) })
	if err != nil {
		settle(1)
		if errors.Is(err, ielts.ErrUnknownDelivery) {
			return "unknown"
		}
		if errors.Is(err, errTutorDenied) {
			return "access"
		}
		return "temporary"
	}
	var result ielts.Output
	if job.claimed && ielts.IsPaper("generate", in) {
		authorize := func() bool { return s.taskLeaseValid(ctx, box) }
		result, err = s.executeClaim(ctx, job, "generate", model, in, nil, authorize)
	} else if job.claimed {
		track := s.recordModelRequest(ctx, callID, box.UserID, "generate", &model)
		result, err = s.executeWorkflow(ctx, job, "generate", model, in, track)
		if errors.Is(err, ielts.ErrNotSent) || errors.Is(err, ielts.ProviderStatus(429)) {
			settle(1)
			return "temporary"
		}
		settleTutorUsage(settle, *model.Tokens, err)
	} else {
		settle(1)
		result, err = s.awaitWorkflow(ctx, box.UserID, job)
	}
	if ctx.Err() != nil {
		return "interrupted"
	}
	if problem := tutorBudgetProblem(err); problem != "" {
		return problem
	}
	if err != nil {
		var status ielts.ProviderStatus
		switch {
		case errors.Is(err, ielts.ErrInput), errors.Is(err, ielts.ErrUnavailable):
			return "model"
		case errors.As(err, &status) && status < 500 && status != 408:
			return "provider"
		case errors.Is(err, ielts.ErrUnknownDelivery), errors.As(err, &status):
			return "unknown"
		default:
			return "format"
		}
	}
	if !s.taskLeaseValid(ctx, box) {
		return "access"
	}
	if paired {
		if len(result.Parts) != 7 {
			return "format"
		}
		listening, err := json.Marshal(ielts.Output{Parts: result.Parts[:4]})
		if err != nil {
			return "format"
		}
		box.MockParts = append(box.MockParts, listening)
		task.Outputs = append(task.Outputs, task.Steps[len(task.Outputs)]+" ✓")
		result.Parts = result.Parts[4:]
	}
	raw, err := json.Marshal(result)
	if err != nil {
		return "format"
	}
	box.MockParts = append(box.MockParts, raw)
	task.Outputs = append(task.Outputs, task.Steps[len(task.Outputs)]+" ✓")
	return ""
}

// Publishing the paper and advancing its checkpoint are one transaction.
// A stale lease or concurrent study save cannot overwrite another edit.
func (s *Server) publishMock(ctx context.Context, box store.TutorMailbox) error {
	if !s.taskLeaseValid(ctx, &box) {
		return errTutorDenied
	}
	task := *box.Current
	box.Current = &task
	now := time.Now().UnixMilli()
	exam, err := assembleTutorMock(box.MockParts, task.SavedSets, now)
	if err != nil {
		return err
	}
	box.MockParts = nil
	task.Outputs = append(task.Outputs, task.Steps[len(task.Outputs)]+" ✓")
	task.SavedSets++
	task.Updated = now
	task.Retries = 0
	task.Status = "queued"
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		doc, err := store.LoadStudy(ctx, tx, s.secrets, box.UserID, "learning")
		if err != nil {
			return err
		}
		data := map[string]json.RawMessage{}
		if doc.Revision != 0 && (json.Unmarshal(doc.Data, &data) != nil || data == nil) {
			return errTutorInvalidResult
		}
		var exams []json.RawMessage
		if data["exams"] != nil && json.Unmarshal(data["exams"], &exams) != nil {
			return errTutorInvalidResult
		}
		data["exams"], err = json.Marshal(append([]json.RawMessage{exam}, exams...))
		if err != nil {
			return err
		}
		doc.Data, err = json.Marshal(data)
		if err != nil || len(doc.Data) > 12<<20 {
			return errTutorStorage
		}
		if err = store.SaveStudy(ctx, tx, s.secrets, doc); err != nil {
			return err
		}
		return store.WriteTutorMailbox(ctx, tx, s.secrets, &box, now)
	})
}

var errTutorStorage = errors.New("study storage limit reached")

type examField = map[string]any

func tutorExamAttempt(id, prompt string, now int64) examField {
	return examField{"id": id, "created": now, "favorite": 0, "template": false, "exercise": examField{"prompt": prompt}, "response": "", "feedback": "", "generated": true, "topic": ""}
}

func assembleTutorMock(raw []json.RawMessage, index int, now int64) (json.RawMessage, error) {
	var items [7]ielts.Output
	if len(raw) != len(items) {
		return nil, errTutorInvalidResult
	}
	for i := range raw {
		if json.Unmarshal(raw[i], &items[i]) != nil {
			return nil, errTutorInvalidResult
		}
	}
	parts := []examField{}
	add := func(skill string, tasks []examField) examField {
		part := examField{"skill": skill, "state": "ready", "deadline": nil, "tasks": tasks}
		parts = append(parts, part)
		return part
	}
	for i, skill := range []string{"listening", "reading"} {
		var paper []examField
		var tasks []examField
		paperID := uuid.NewString()
		for p, source := range items[i].Parts {
			section := examField{"id": uuid.NewString(), "paperId": paperID, "createdAt": now, "submitted": false, "source": "workflow", "title": source.Title, "targetVocab": ""}
			if skill == "listening" {
				section["number"], section["transcript"], section["scenario"] = p+1, source.Transcript, source.Scenario
				if len(source.FormRows) > 0 {
					section["formRows"] = ielts.PaperFormRows(source, len(tasks))
				}
				if len(source.MapLabels) > 0 {
					section["mapLabels"] = source.MapLabels
				}
				if len(source.MapFeatures) > 0 {
					section["mapFeatures"] = source.MapFeatures
				}
			} else {
				section["label"], section["paragraphs"] = fmt.Sprint("Passage ", p+1), source.Paragraphs
			}
			questions := []examField{}
			for _, q := range source.Questions {
				id := uuid.NewString()
				tasks = append(tasks, tutorExamAttempt(id, q.Prompt, now))
				question := examField{"id": id, "type": q.Type, "number": len(tasks), "prompt": q.Prompt, "answer": q.Answer, "instructions": q.Instructions, "evidence": q.Evidence, "explanation": q.Explanation}
				if len(q.Options) > 0 {
					question["options"] = q.Options
				}
				questions = append(questions, question)
			}
			section["questions"] = questions
			paper = append(paper, section)
		}
		if len(tasks) != 40 {
			return nil, errTutorInvalidResult
		}
		add(skill, tasks)["paper"] = paper
	}
	var drafts, writing []examField
	for _, i := range []int{2, 3} {
		cfg := mockInput(index, i).Config
		id := uuid.NewString()
		draft := examField{"id": id, "taskKind": cfg["kind"], "subType": cfg["subType"], "topic": "", "prompt": items[i].Prompt, "response": "", "feedback": "", "source": "workflow", "updatedAt": now}
		a := tutorExamAttempt(id, items[i].Prompt, now)
		if len(items[i].Table) > 0 {
			draft["table"] = items[i].Table
			a["exercise"].(examField)["table"] = items[i].Table
		}
		if len(items[i].ChartLabels) > 0 {
			draft["chartLabels"], draft["chartSeries"] = items[i].ChartLabels, items[i].ChartSeries
		}
		drafts = append(drafts, draft)
		writing = append(writing, a)
	}
	add("writing", writing)["drafts"] = drafts
	var prompts []string
	var speaking []examField
	for _, item := range items[4:] {
		for _, q := range item.Questions {
			prompts = append(prompts, q.Question)
			speaking = append(speaking, tutorExamAttempt(uuid.NewString(), q.Question, now))
		}
	}
	if len(prompts) != 17 {
		return nil, errTutorInvalidResult
	}
	add("speaking", speaking)["oral"] = examField{"id": uuid.NewString(), "mode": "exam", "part": "full", "scenario": "", "prompts": prompts, "modifiers": examField{}, "voiceOnly": false, "showSubtitles": true, "transcriptNotes": "", "feedback": "", "turns": []examField{{"role": "examiner", "text": prompts[0], "at": now, "promptIndex": 0}}, "source": "workflow", "createdAt": now}
	return json.Marshal(examField{"id": uuid.NewString(), "name": fmt.Sprintf("IELTS · 模拟考试 %02d", index+1), "created": now, "parts": parts})
}
