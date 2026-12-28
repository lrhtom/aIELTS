package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
)

func legacyTime(s string) int64 {
	parsed, err := time.Parse("2006-01-02 15:04:05", s)
	if err != nil {
		parsed, err = time.Parse(time.RFC3339Nano, s)
	}
	if err != nil {
		return 0
	}
	return parsed.UnixMilli()
}

func enrichLearning(tx *gorm.DB, codec *SecretCodec, account *accountProjection) error {
	var plans []map[string]json.RawMessage
	if err := json.Unmarshal(account.Learning["plans"], &plans); err != nil {
		return err
	}
	byID := map[string]map[string]json.RawMessage{}
	for _, p := range plans {
		var id string
		if err := json.Unmarshal(p["id"], &id); err != nil {
			return err
		}
		byID[id] = p
		p["articleCopyDraft"] = json.RawMessage(`""`)
		p["articleCopyDone"] = json.RawMessage("false")
		p["storyModeStage"] = json.RawMessage("0")
		p["storyModeDone"] = json.RawMessage("false")
	}
	var rows []LegacyRecord
	names := []string{"vocab_article_copy_cache", "vocab_story_mode_cache", "creative_workshop_pages", "user_shortcuts"}
	if err := tx.Where("owner = ? AND collection IN ?", account.Owner, names).Order("source_id").Find(&rows).Error; err != nil {
		return err
	}
	workshops := []map[string]any{}
	links := []map[string]any{}
	for _, row := range rows {
		raw, err := row.open(codec)
		if err != nil {
			return err
		}
		var r struct {
			ID           uint64 `json:"id"`
			Owner        uint64 `json:"user_id"`
			Title        string
			URL          string
			Created      string  `json:"created_at"`
			Updated      string  `json:"updated_at"`
			Description  string  `json:"method_prompt"`
			HTML         string  `json:"generated_html"`
			Favorite     boolInt `json:"is_favorited"`
			Plan         uint64  `json:"plan_id"`
			Article      string  `json:"article_text"`
			ArticleTitle string  `json:"article_title"`
			Positions    string  `json:"word_positions"`
			Translation  string  `json:"article_translation"`
			Draft        string  `json:"typed_text"`
			Story        string  `json:"story_text"`
			StoryTitle   string  `json:"story_title"`
			Clicked      string  `json:"clicked_words"`
			Targets      string  `json:"target_words"`
		}
		if err := json.Unmarshal(raw, &r); err != nil || r.ID != row.SourceID || r.Owner != account.Owner {
			return errors.New("invalid learning ownership")
		}
		switch row.Collection {
		case "creative_workshop_pages":
			workshops = append(workshops, map[string]any{"id": fmt.Sprintf("legacy-workshop-%d", r.ID), "title": r.Title, "description": r.Description, "html": r.HTML, "favorite": bool(r.Favorite), "createdAt": legacyTime(r.Created), "updatedAt": legacyTime(r.Updated), "source": "workflow"})
		case "user_shortcuts":
			u, err := url.Parse(r.URL)
			if err != nil || u.User != nil || !((u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" || strings.HasPrefix(r.URL, "/") && !strings.HasPrefix(r.URL, "//")) {
				return errors.New("unsupported shortcut target")
			}
			links = append(links, map[string]any{"id": fmt.Sprintf("legacy-link-%d", r.ID), "label": r.Title, "href": r.URL})
		default:
			plan := byID[fmt.Sprintf("legacy-plan-%d", r.Plan)]
			if plan == nil {
				return errors.New("unknown cache plan")
			}
			// The latest cache is the active draft. Older versions remain in the archive.
			if row.Collection == "vocab_article_copy_cache" {
				if r.Positions != "" {
					var positions map[string]json.RawMessage
					if err := json.Unmarshal([]byte(r.Positions), &positions); err != nil {
						return err
					}
					words := make([]string, 0, len(positions))
					for word := range positions {
						words = append(words, word)
					}
					slices.Sort(words)
					plan["articleTargets"], err = json.Marshal(words)
					if err != nil {
						return err
					}
				}
				for key, text := range map[string]string{"articleTitle": r.ArticleTitle, "articleText": r.Article, "articleTranslation": r.Translation, "articleCopyDraft": r.Draft} {
					plan[key], err = json.Marshal(text)
					if err != nil {
						return err
					}
				}
			} else {
				for key, text := range map[string]string{"storyTitle": r.StoryTitle, "storyText": r.Story} {
					plan[key], err = json.Marshal(text)
					if err != nil {
						return err
					}
				}
				for key, raw := range map[string]string{"storyClicked": r.Clicked, "storyTargets": r.Targets} {
					var words []string
					if err := json.Unmarshal([]byte(raw), &words); err != nil {
						return err
					}
					plan[key], err = json.Marshal(words)
					if err != nil {
						return err
					}
				}
			}
		}
	}
	for field, value := range map[string]any{"plans": plans, "workshopProjects": workshops, "shortcuts": links} {
		data, err := json.Marshal(value)
		if err != nil {
			return err
		}
		account.Learning[field] = data
	}
	return nil
}

type boolInt bool

func (b *boolInt) UnmarshalJSON(data []byte) error {
	switch string(data) {
	case "1", "true":
		*b = true
	case "0", "false", "null":
		*b = false
	default:
		return errors.New("invalid legacy flag")
	}
	return nil
}
