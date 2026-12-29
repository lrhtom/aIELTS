package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"gorm.io/gorm"
)

// LegacyWriting is the allowlist for the historical writing screen. The raw
// envelope, profile, internal ownership and account metadata never leave storage.
type LegacyWriting struct {
	ID          uint64          `json:"id"`
	Kind        string          `json:"service_type"`
	Task        string          `json:"task"`
	Title       string          `json:"title"`
	CreatedAt   string          `json:"created_at"`
	Favorite    bool            `json:"favorite"`
	FavoritedAt *string         `json:"favorited_at,omitempty"`
	Content     json.RawMessage `json:"content,omitempty"`
}

func LoadLegacyWriting(ctx context.Context, db *gorm.DB, codec *SecretCodec, userID, recordID uint64) ([]LegacyWriting, error) {
	out := []LegacyWriting{}
	if userID == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	owners := db.Model(&LegacyBinding{}).Select("owner").Where("user_id = ?", userID)
	query := db.WithContext(ctx).Where("collection = ? AND owner IN (?)", "writing_service_records", owners)
	if recordID != 0 {
		query = query.Where("source_id = ?", recordID)
	}
	var rows []LegacyRecord
	if err := query.Order("source_id DESC").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("read legacy writing: %w", err)
	}
	if recordID != 0 && len(rows) == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	for _, r := range rows {
		payload, err := r.open(codec)
		if err != nil {
			return nil, err
		}
		var raw struct {
			LegacyWriting
			Owner uint64 `json:"user_id"`
			Body  string `json:"content"`
		}
		if json.Unmarshal(payload, &raw) != nil || raw.Owner != r.Owner || raw.ID != r.SourceID {
			return nil, errors.New("invalid historical writing identity")
		}
		item := raw.LegacyWriting
		item.Favorite = raw.FavoritedAt != nil
		var content struct {
			Task          string          `json:"task_type"`
			Prompt        string          `json:"prompt,omitempty"`
			Text          string          `json:"text,omitempty"`
			Result        json.RawMessage `json:"result,omitempty"`
			Topic         string          `json:"topic,omitempty"`
			OriginalTopic string          `json:"original_topic,omitempty"`
			Synonyms      json.RawMessage `json:"synonymsMap,omitempty"`
			Part1         json.RawMessage `json:"part1,omitempty"`
			Part2         json.RawMessage `json:"part2,omitempty"`
			Part3         json.RawMessage `json:"part3,omitempty"`
		}
		if json.Unmarshal([]byte(raw.Body), &content) != nil {
			return nil, errors.New("invalid historical writing content")
		}
		switch item.Kind {
		case "task1_teacher":
			item.Task = "task1"
		case "task2_teacher":
			item.Task = "task2"
		case "correction", "opinion_drill", "typing_chat":
			item.Task = content.Task
		default:
			return nil, errors.New("unknown historical writing service")
		}
		if recordID != 0 {
			item.Content, err = json.Marshal(content)
			if err != nil {
				return nil, err
			}
		}
		out = append(out, item)
	}
	return out, nil
}
