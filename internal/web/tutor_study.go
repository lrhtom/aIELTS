package web

import (
	"encoding/json"
	"strings"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
)

// Only this projection reaches the learner. Its source is the bound owner's
// encrypted learning document. Neither records nor their IDs enter chat history.
type privateStudyReport struct {
	Kind     string `json:"kind"`
	Words    int    `json:"words"`
	Cards    int    `json:"cards"`
	Skill    string `json:"skill,omitempty"`
	Answered int    `json:"answered"`
	Total    int    `json:"total"`
	Excerpt  string `json:"excerpt,omitempty"`
}
type studySection struct {
	Submitted bool
	CreatedAt int64
	Questions []struct{ ID string }
}
type scheduledItem struct {
	FSRS struct {
		DueAt int64
		State int
	}
}

func countDue(items []scheduledItem, now int64) int {
	count := 0
	for _, item := range items {
		if item.FSRS.State > 0 && item.FSRS.State <= 3 && item.FSRS.DueAt > 0 && item.FSRS.DueAt <= now {
			count++
		}
	}
	return count
}

func projectStudyReport(raw []byte, action string, now int64) (*privateStudyReport, error) {
	var doc struct {
		Plans                              []struct{ Words []scheduledItem }
		CustomDecks                        []struct{ Cards []scheduledItem }
		ReadingPassages, ListeningSections []studySection
		ReadingAnswers, ListeningAnswers   map[string]string
	}
	if len(raw) > 0 && json.Unmarshal(raw, &doc) != nil {
		return nil, errTutorDenied
	}
	switch action {
	case ielts.TutorDue:
		report := &privateStudyReport{Kind: "due"}
		for _, plan := range doc.Plans {
			report.Words += countDue(plan.Words, now)
		}
		for _, deck := range doc.CustomDecks {
			report.Cards += countDue(deck.Cards, now)
		}
		return report, nil
	case ielts.TutorEvidence:
		report := &privateStudyReport{Kind: "attempt"}
		var latest int64
		for _, group := range []struct {
			skill    string
			sections []studySection
			answers  map[string]string
		}{
			{"reading", doc.ReadingPassages, doc.ReadingAnswers}, {"listening", doc.ListeningSections, doc.ListeningAnswers},
		} {
			for _, section := range group.sections {
				if !section.Submitted || section.CreatedAt < latest || len(section.Questions) == 0 {
					continue
				}
				latest = section.CreatedAt
				report = &privateStudyReport{Kind: "attempt", Skill: group.skill, Total: len(section.Questions)}
				for _, q := range section.Questions {
					if q.ID == "" {
						continue
					}
					answer := strings.TrimSpace(group.answers[q.ID])
					if answer == "" {
						continue
					}
					report.Answered++
					if report.Excerpt == "" {
						runes := []rune(answer)
						report.Excerpt = string(runes[:min(180, len(runes))])
					}
				}
			}
		}
		return report, nil
	default:
		return nil, errTutorDenied
	}
}
