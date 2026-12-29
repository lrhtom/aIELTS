package store

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"gorm.io/gorm"
)

type LegacyQuestion struct {
	ServiceType string  `json:"service_type,omitempty"`
	ID          uint64  `json:"id"`
	Title       string  `json:"title"`
	Skill       string  `json:"skill"`
	Created     string  `json:"created_at"`
	Answered    *string `json:"answered_at"`
	Favorite    *string `json:"favorited_at"`
	Content     any     `json:"content,omitempty"`
	Answer      any     `json:"answer,omitempty"`
	Feedback    any     `json:"feedback,omitempty"`
}

func cleanPracticeData(v any) any {
	switch data := v.(type) {
	case []any:
		for i, value := range data {
			data[i] = cleanPracticeData(value)
		}
	case map[string]any:
		for k, value := range data {
			name := strings.ToLower(strings.ReplaceAll(k, "_", ""))
			switch name {
			case "apikey", "userid", "owner", "token", "password", "authorization", "pythoncode", "htmlcontent", "imageurl", "mapimagepath", "audiofile", "audiourl", "imagebase64", "audiobase64":
				delete(data, k)
			default:
				data[k] = cleanPracticeData(value)
			}
		}
	}
	return v
}

func LoadLegacyQuestions(ctx context.Context, db *gorm.DB, codec *SecretCodec, uid, id uint64) ([]LegacyQuestion, error) {
	out := []LegacyQuestion{}
	if uid == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	owners := db.Model(&LegacyBinding{}).Select("owner").Where("user_id = ?", uid)
	q := db.WithContext(ctx).Where("collection = ? AND owner IN (?)", "ai_questions", owners)
	if id != 0 {
		q = q.Where("source_id = ?", id)
	}
	var rows []LegacyRecord
	if err := q.Order("source_id DESC").Find(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) == 0 && id != 0 {
		return nil, gorm.ErrRecordNotFound
	}
	for _, row := range rows {
		raw, err := row.open(codec)
		if err != nil {
			return nil, err
		}
		var data struct {
			LegacyQuestion
			Subtype  string `json:"subtype"`
			UserID   uint64 `json:"user_id"`
			Problem  string `json:"content_json"`
			Response string `json:"user_answer_json"`
			Report   string `json:"ai_feedback_json"`
		}
		if json.Unmarshal(raw, &data) != nil || data.ID != row.SourceID || row.Owner != data.UserID {
			return nil, errors.New("invalid question identity")
		}
		item := data.LegacyQuestion
		item.ServiceType = ""
		if item.Skill == "writing" && (data.Subtype == "opinion_drill" || data.Subtype == "typing_chat") {
			item.ServiceType = data.Subtype
		}
		item.Content = nil
		item.Answer = nil
		item.Feedback = nil
		if id != 0 {
			for dest, src := range map[*any]string{&item.Content: data.Problem, &item.Answer: data.Response, &item.Feedback: data.Report} {
				if src == "" || src == "{}" || src == "[]" {
					continue
				}
				if json.Unmarshal([]byte(src), dest) != nil {
					return nil, errors.New("invalid exercise detail")
				}
				*dest = cleanPracticeData(*dest)
			}
		}
		out = append(out, item)
	}
	return out, nil
}
