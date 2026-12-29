package web

import (
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

func prependUnique(rows []any, text string, _ int64) ([]any, error) {
	for _, value := range rows {
		if value == text {
			return rows, nil
		}
	}
	return append([]any{text}, rows...), nil
}
func addTodo(rows []any, text string, _ int64) ([]any, error) { return insertTask(rows, text, "") }
func insertTask(rows []any, text, date string) ([]any, error) {
	for _, value := range rows {
		row, _ := value.(learningRecord)
		if row["text"] == text && row["done"] != true {
			return rows, nil
		}
	}
	item := learningRecord{"text": text, "done": false}
	if date != "" {
		item["dueDate"] = date
	}
	return append([]any{item}, rows...), nil
}
func editPair(text string) (string, string, error) {
	left, right, ok := strings.Cut(text, "|")
	left, right = strings.TrimSpace(left), strings.TrimSpace(right)
	if !ok || left == "" || right == "" || strings.ContainsAny(right, "|\n") || strings.Contains(left, "\n") {
		return "", "", ielts.ErrInput
	}
	return left, right, nil
}
func addReview(rows []any, text string, _ int64) ([]any, error) {
	date, task, err := editPair(text)
	if err != nil {
		return nil, err
	}
	if _, err = time.Parse(time.DateOnly, date); err != nil {
		return nil, ielts.ErrInput
	}
	return insertTask(rows, date+" · "+task, date)
}
func exactRecord(rows []any, field, key string) (learningRecord, error) {
	var target learningRecord
	for _, value := range rows {
		row, _ := value.(learningRecord)
		if row[field] == key {
			if target != nil {
				return nil, ielts.ErrInput
			}
			target = row
		}
	}
	if target == nil {
		return nil, ielts.ErrInput
	}
	return target, nil
}
func changeTodo(rows []any, text string, _ int64) ([]any, error) {
	key, next, err := editPair(text)
	if err != nil {
		return nil, err
	}
	item, err := exactRecord(rows, "text", key)
	if err != nil {
		return nil, err
	}
	if next == "done" {
		item["done"] = true
	} else {
		item["text"] = next
	}
	return rows, nil
}
func changePlan(rows []any, text string, _ int64) ([]any, error) {
	key, value, err := editPair(text)
	if err != nil {
		return nil, err
	}
	count, err := strconv.ParseUint(value, 10, 8)
	if err != nil || len(value) > 3 || count < 1 || count > 200 {
		return nil, ielts.ErrInput
	}
	item, err := exactRecord(rows, "name", key)
	if err != nil {
		return nil, err
	}
	item["dailyCount"] = count
	return rows, nil
}
func reviewState(id string, now int64) learningRecord {
	return learningRecord{"cardId": id, "reps": 0, "lapses": 0, "stability": 0, "difficulty": 5, "state": 0, "dueAt": now, "lastReviewAt": nil, "version": 1}
}
func wordList(text string, now int64, cards bool) ([]learningRecord, error) {
	lines := strings.Split(text, "\n")
	if len(lines) > 20 {
		return nil, ielts.ErrInput
	}
	words := make([]learningRecord, 0, len(lines))
	for _, line := range lines {
		word, meaning, err := editPair(line)
		if err != nil {
			return nil, err
		}
		id := uuid.NewString()
		item := learningRecord{"id": id, "fsrs": reviewState(id, now)}
		if cards {
			item["front"], item["back"], item["hint"] = word, meaning, ""
		} else {
			item["word"], item["meaning"], item["phonetic"], item["example"] = word, meaning, "", ""
		}
		words = append(words, item)
	}
	return words, nil
}
func addPlan(rows []any, text string, now int64) ([]any, error) {
	title, body, ok := strings.Cut(text, "\n")
	title = strings.TrimSpace(title)
	if !ok || title == "" {
		return nil, ielts.ErrInput
	}
	for _, value := range rows {
		row, _ := value.(learningRecord)
		if row["name"] == title {
			return nil, ielts.ErrInput
		}
	}
	words, err := wordList(body, now, false)
	if err != nil {
		return nil, err
	}
	plan := learningRecord{"id": uuid.NewString(), "name": title, "words": words, "dailyCount": len(words), "lockedDay": nil, "studiedTodayIds": []string{}, "favorite": false, "createdAt": now, "articleCopyDraft": "", "articleCopyDone": false, "storyModeStage": 0, "storyModeDone": false}
	return append([]any{plan}, rows...), nil
}

const tutorBookName = "小 A 老师"

func addCards(rows []any, text string, now int64) ([]any, error) {
	cards, err := wordList(text, now, true)
	if err != nil {
		return nil, err
	}
	deck := learningRecord{"id": uuid.NewString(), "title": cards[0]["front"], "description": tutorBookName, "dailyCount": min(10, len(cards)), "favorite": false, "createdAt": now, "cards": cards}
	return append([]any{deck}, rows...), nil
}
func addLegacyCard(rows []any, text string, now int64) ([]any, error) {
	return addCards(rows, strings.Replace(text, "\t", "|", 1), now)
}
func addLegacyWord(rows []any, text string, now int64) ([]any, error) {
	return addVocabulary(rows, strings.Replace(text, "\t", "|", 1), now)
}
func addVocabulary(rows []any, text string, _ int64) ([]any, error) {
	return insertWords(rows, text, "term", func(term, meaning string) learningRecord { return learningRecord{"term": term, "meaning": meaning} })
}
func insertWords(rows []any, text, field string, makeWord func(string, string) learningRecord) ([]any, error) {
	existing := map[string]bool{}
	for _, value := range rows {
		row, _ := value.(learningRecord)
		term, _ := row[field].(string)
		existing[strings.ToLower(strings.TrimSpace(term))] = true
	}
	for _, line := range strings.Split(text, "\n") {
		term, meaning, err := editPair(line)
		if err != nil {
			return nil, err
		}
		key := strings.ToLower(term)
		if !existing[key] {
			rows = append(rows, makeWord(term, meaning))
			existing[key] = true
		}
	}
	return rows, nil
}
func addMistakes(rows []any, text string, now int64) ([]any, error) {
	var book learningRecord
	for _, value := range rows {
		row, _ := value.(learningRecord)
		if row["isPublic"] == false && row["description"] == tutorBookName {
			book = row
			break
		}
	}
	if book == nil {
		book = learningRecord{"id": uuid.NewString(), "title": tutorBookName, "description": tutorBookName, "color": "blue", "isPublic": false, "createdAt": now, "entries": []any{}}
		rows = append([]any{book}, rows...)
	}
	entries, ok := book["entries"].([]any)
	if !ok {
		return nil, ielts.ErrInput
	}
	updated, err := insertWords(entries, text, "word", func(term, meaning string) learningRecord {
		return learningRecord{"id": uuid.NewString(), "word": term, "customMeaning": meaning, "tags": []string{"mistake"}, "notes": tutorBookName, "phonetic": "", "masteryLevel": 0, "addedAt": now, "lastReviewed": nil}
	})
	if err != nil {
		return nil, err
	}
	book["entries"] = updated
	return rows, nil
}
