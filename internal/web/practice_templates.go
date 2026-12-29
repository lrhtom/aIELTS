package web

import (
	"encoding/json"
	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
	"gorm.io/gorm/clause"
	"strings"
)

// Only these fields may cross the boundary from a private exercise into the catalog.
type templateTask struct {
	Prompt      string     `json:"prompt"`
	TaskKind    string     `json:"taskKind"`
	SubType     string     `json:"subType"`
	Table       [][]string `json:"table,omitempty"`
	ChartLabels []string   `json:"chartLabels,omitempty"`
	ChartSeries []struct {
		Label  string    `json:"label"`
		Values []float64 `json:"values"`
	} `json:"chartSeries,omitempty"`
	FlowchartSteps []string `json:"flowchartSteps,omitempty"`
	MapNote        string   `json:"mapSvgNote,omitempty"`
}
type templatePrompt struct {
	Prompts []string `json:"prompts"`
	Part    string   `json:"part"`
}

func cleanTemplate(skill string, data json.RawMessage) ([]byte, bool) {
	var content any
	switch skill {
	case "reading", "listening":
		var parts []ielts.PaperPart
		if json.Unmarshal(data, &parts) != nil || len(parts) < 1 || len(parts) > 4 {
			return nil, false
		}
		for _, p := range parts {
			if len(p.Questions) < 1 || len(p.Questions) > 80 || p.Title == "" {
				return nil, false
			}
			if skill == "reading" && len(p.Paragraphs) == 0 || skill == "listening" && (p.Transcript == "" || p.Number < 1 || p.Number > 4) {
				return nil, false
			}
			for _, q := range p.Questions {
				if strings.TrimSpace(q.Prompt) == "" || strings.TrimSpace(q.Answer) == "" || q.Type == "" || (q.Type == "multiple_choice" && len(q.Options) < 2) {
					return nil, false
				}
			}
		}
		content = parts
	case "speaking":
		var oral templatePrompt
		if json.Unmarshal(data, &oral) != nil || len(oral.Prompts) < 1 || len(oral.Prompts) > 100 {
			return nil, false
		}
		for _, prompt := range oral.Prompts {
			if strings.TrimSpace(prompt) == "" {
				return nil, false
			}
		}
		switch oral.Part {
		case "part1", "part2", "part3", "full":
		default:
			return nil, false
		}
		content = oral
	case "writing":
		var task templateTask
		if json.Unmarshal(data, &task) != nil || strings.TrimSpace(task.Prompt) == "" {
			return nil, false
		}
		switch task.TaskKind {
		case "task1", "task2", "full_t1", "full_t2":
		default:
			return nil, false
		}
		content = task
	default:
		return nil, false
	}
	body, err := json.Marshal(content)
	return body, err == nil && len(body) <= 1<<20
}
func (s *Server) practiceTemplates(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	user, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	admin := user.Role == store.RoleAdmin
	db := s.db.WithContext(c.Request.Context())
	if c.Request.Method == "PUT" {
		if !admin {
			studyError(c, 403, api.CodeForbidden)
			return
		}
		var in struct {
			Skill, Source string
			Revision      uint64
			Data          json.RawMessage
		}
		if c.ShouldBindJSON(&in) != nil || len(in.Source) > 128 {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		switch in.Skill {
		case "reading", "listening", "writing", "speaking":
		default:
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		row := store.PracticePublication{Skill: in.Skill, Source: in.Source, Revision: in.Revision + 1}
		if in.Source != "" {
			data, valid := cleanTemplate(in.Skill, in.Data)
			if !valid {
				studyError(c, 400, api.CodeInvalidRequest)
				return
			}
			row.Content = string(data)
		}
		tx := db
		if in.Revision == 0 {
			tx = db.Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
		} else {
			tx = db.Model(&row).Where("revision = ?", in.Revision).Select("revision", "source", "content").Updates(&row)
		}
		if tx.Error != nil {
			studyError(c, 500, api.CodeInternal)
			return
		}
		if tx.RowsAffected != 1 {
			studyError(c, 409, api.CodeConflict)
			return
		}
	}
	var rows []store.PracticePublication
	if db.Order("skill").Find(&rows).Error != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	result := []gin.H{}
	for _, row := range rows {
		if row.Content == "" && !admin {
			continue
		}
		entry := gin.H{"skill": row.Skill, "revision": row.Revision}
		if row.Content != "" {
			entry["data"] = json.RawMessage(row.Content)
		}
		if admin {
			entry["source"] = row.Source
		}
		result = append(result, entry)
	}
	c.JSON(200, gin.H{"account": user.PublicID, "items": result})
}
