package store

import (
	"encoding/json"
	"errors"
	"fmt"

	"gorm.io/gorm"
)

// Read only verified bindings. A username in a snapshot is not proof of ownership.
// Keep historical free text encrypted at rest, and do not infer scores for
// questions introduced after the original survey.
func boundSurveys(db *gorm.DB, codec *SecretCodec, userID uint64, admin bool) ([]Survey, error) {
	bindings := db.Model(&LegacyBinding{}).Select("owner")
	if !admin {
		bindings = bindings.Where("user_id = ?", userID)
	}
	var rows []LegacyRecord
	if err := db.Where("collection = ? AND owner IN (?)", "api_surveyresponse", bindings).
		Order("source_id DESC").Find(&rows).Error; err != nil {
		return nil, err
	}
	var surveys []Survey
	for _, record := range rows {
		raw, err := record.open(codec)
		if err != nil {
			return nil, err
		}
		var r struct {
			ID           uint64 `json:"id"`
			Owner        uint64 `json:"user_id"`
			Created      string `json:"created_at"`
			Prep         string `json:"prep_duration"`
			Target       string `json:"target_band"`
			All          int    `json:"q_all_skills"`
			Reading      int    `json:"q_reading_relevant"`
			Listening    int    `json:"q_listening_clear"`
			Speaking     int    `json:"q_speaking_anxiety"`
			Writing      int    `json:"q_writing_feedback"`
			Memory       int    `json:"q_vocab_memory"`
			Navigation   int    `json:"q_easy_navigate"`
			Recommend    int    `json:"q_recommend"`
			Useful       string `json:"most_useful"`
			Improvements string `json:"improvements"`
			Comment      string `json:"other_comments"`
		}
		if json.Unmarshal(raw, &r) != nil || r.Owner != record.Owner || r.ID != record.SourceID {
			return nil, errors.New("legacy survey identity mismatch")
		}
		surveys = append(surveys, Survey{
			ID: fmt.Sprintf("legacy-%d", r.ID), CreatedAt: legacyTime(r.Created),
			PrepDuration: r.Prep, TargetBand: r.Target, MostUseful: r.Useful,
			Improvements: r.Improvements, Comment: r.Comment,
			Ratings: map[string]int{
				"allSkills": r.All, "readingRelevant": r.Reading, "listeningClear": r.Listening,
				"speakingAnxiety": r.Speaking, "writingFeedback": r.Writing,
				"vocabMemory": r.Memory, "easyNavigate": r.Navigation, "recommend": r.Recommend,
			},
		})
	}
	return surveys, nil
}
