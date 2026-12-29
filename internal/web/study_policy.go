package web

import (
	"encoding/json"
	"strings"
	"time"
)

type learningPlanPolicy struct {
	ID, LockedDay                     string
	DailyCount                        int
	CopyReviewDays, ArticleReviewDays *int
	StudiedTodayIDs                   []string
}
type privateBookPolicy struct {
	ID      string
	Entries []struct{ Word string }
}
type learningPolicy struct {
	Plans     []learningPlanPolicy
	Notebooks []privateBookPolicy
	Exams     []struct {
		ID    string
		Parts []examPolicy
	}
}
type examPolicy struct {
	Skill, State string
	Deadline     int64
	Tasks        []struct{ ID, Response string }
}

func reviewPeriod(days *int, fallback int) int {
	if days == nil {
		return fallback
	}
	return *days
}
func wordCounts(book privateBookPolicy) map[string]int {
	counts := map[string]int{}
	for _, entry := range book.Entries {
		counts[strings.ToLower(strings.TrimSpace(entry.Word))]++
	}
	return counts
}

func validStudyChange(previous, proposed []byte, admin bool, now time.Time) bool {
	return len(rejectedStudyFields(previous, proposed, admin, now)) == 0
}

// Let clients restore only the rejected collections, keeping unrelated edits.
// A malformed document is never accepted or reflected in an error response.
func rejectedStudyFields(previous, proposed []byte, admin bool, now time.Time) []string {
	var old, next learningPolicy
	if (len(previous) > 0 && json.Unmarshal(previous, &old) != nil) || json.Unmarshal(proposed, &next) != nil {
		return []string{"plans", "notebooks", "exams"}
	}
	var fields []string
	if (!admin && len(next.Plans) > max(3, len(old.Plans))) || !validPlanChange(old, next, now) {
		fields = append(fields, "plans")
	}
	if (!admin && len(next.Notebooks) > max(10, len(old.Notebooks))) || !validNotebookChange(old, next) {
		fields = append(fields, "notebooks")
	}
	if !validExamChange(old, next, now) {
		fields = append(fields, "exams")
	}
	return fields
}

func validPlanChange(old, next learningPolicy, now time.Time) bool {
	today := now.In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)
	plans := map[string]learningPlanPolicy{}
	for _, p := range old.Plans {
		plans[p.ID] = p
	}
	seen := map[string]bool{}
	for _, p := range next.Plans {
		if p.ID == "" || seen[p.ID] {
			return false
		}
		seen[p.ID] = true
		before := plans[p.ID]
		if before.LockedDay == today && (p.LockedDay != today || p.DailyCount != before.DailyCount || reviewPeriod(p.CopyReviewDays, 2) != reviewPeriod(before.CopyReviewDays, 2) || reviewPeriod(p.ArticleReviewDays, 7) != reviewPeriod(before.ArticleReviewDays, 7)) {
			return false
		}
		if p.LockedDay == today && p.DailyCount > 0 && len(p.StudiedTodayIDs) > max(p.DailyCount, len(before.StudiedTodayIDs)) {
			return false
		}
	}
	return true
}

func validNotebookChange(old, next learningPolicy) bool {
	books := map[string]privateBookPolicy{}
	for _, book := range old.Notebooks {
		books[book.ID] = book
	}
	seen := map[string]bool{}
	for _, book := range next.Notebooks {
		if book.ID == "" || seen[book.ID] {
			return false
		}
		seen[book.ID] = true
		prior := wordCounts(books[book.ID])
		for term, count := range wordCounts(book) {
			if count > prior[term] && (term == "" || count > 1) {
				return false
			}
		}
	}
	return true
}

func validExamChange(old, next learningPolicy, now time.Time) bool {
	exams := map[string][]examPolicy{}
	for _, exam := range old.Exams {
		exams[exam.ID] = exam.Parts
	}
	seen := map[string]bool{}
	for _, exam := range next.Exams {
		if exam.ID == "" || seen[exam.ID] {
			return false
		}
		seen[exam.ID] = true
		prior := exams[exam.ID]
		if len(prior) > 0 && len(prior) != len(exam.Parts) {
			return false
		}
		open := false
		for i, p := range exam.Parts {
			if open && p.State != "ready" {
				return false
			}
			open = p.State == "ready" || p.State == "running"
			before := examPolicy{State: "ready", Skill: p.Skill}
			if i < len(prior) {
				before = prior[i]
			}
			duration, known := map[string]int64{"reading": 60, "writing": 60, "listening": 32, "speaking": 0}[p.Skill]
			if !known || before.Skill != p.Skill {
				return false
			}
			switch p.State {
			case "ready", "running", "forfeited", "submitted", "expired":
			default:
				return false
			}
			if before.State == "ready" {
				if p.State == "ready" {
					if p.Deadline != 0 {
						return false
					}
					continue
				}
				if p.State != "running" {
					return false
				}
				// Permit transit latency but never extend the server-side maximum duration.
				if duration == 0 {
					if p.Deadline != 0 {
						return false
					}
				} else if p.Deadline > now.UnixMilli()+duration*60000+2000 || p.Deadline < now.UnixMilli()+duration*60000-90000 {
					return false
				}
				continue
			}
			if p.Deadline != before.Deadline || p.State == "ready" || len(p.Tasks) != len(before.Tasks) {
				return false
			}
			closed := before.State != "running"
			if closed && p.State != before.State {
				return false
			}
			late := before.Deadline > 0 && now.UnixMilli() > before.Deadline+60000
			if late && p.State == "running" {
				return false
			}
			answered := false
			for k, task := range p.Tasks {
				if task.ID != before.Tasks[k].ID || ((late || closed) && task.Response != before.Tasks[k].Response) {
					return false
				}
				answered = answered || strings.TrimSpace(task.Response) != ""
			}
			if !closed && late && ((answered && p.State != "submitted") || (!answered && p.State != "expired")) {
				return false
			}
			if !closed && p.State == "expired" && (p.Deadline == 0 || now.UnixMilli() < p.Deadline || answered) {
				return false
			}
		}
	}
	return true
}
