package store

import (
	"context"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
)

type PromptPost struct {
	ID            string `gorm:"size:36;primaryKey" json:"id"`
	Owner         uint64 `gorm:"index" json:"-"`
	Title         string `json:"title"`
	Skill         string `json:"skill"`
	Content       string `json:"content"`
	Author        string `json:"author"`
	CreatedAt     int64  `gorm:"autoCreateTime:milli" json:"createdAt"`
	Likes         int    `gorm:"-" json:"likes"`
	FavoriteCount int    `gorm:"-" json:"favoriteCount"`
	Liked         bool   `gorm:"-" json:"liked"`
	Favorited     bool   `gorm:"-" json:"favorited"`
	Mine          bool   `gorm:"-" json:"mine"`
}
type PromptReaction struct {
	PostID string `gorm:"size:36;primaryKey"`
	UserID uint64 `gorm:"primaryKey;autoIncrement:false"`
	Kind   string `gorm:"size:16;primaryKey"`
}
type PromptAction struct {
	Action, ID, Title, Skill, Content string
	Value                             *bool
}

func Community(ctx context.Context, db *gorm.DB, u *User, in *PromptAction) ([]PromptPost, error) {
	if u == nil || u.Status != StatusActive {
		return nil, ErrClassDenied
	}
	q := db.WithContext(ctx)
	if in != nil {
		err := q.Transaction(func(tx *gorm.DB) error {
			if in.Action == "publish" {
				switch in.Skill {
				case "general", "reading", "listening", "writing", "speaking":
				default:
					return ErrPlatformInput
				}
				title := strings.TrimSpace(in.Title)
				content := strings.TrimSpace(in.Content)
				if len(title) > 300 || title == "" || len(content) > 12000 || content == "" {
					return ErrPlatformInput
				}
				name := u.DisplayName
				if name == "" {
					name = u.Username
				}
				return tx.Create(&PromptPost{ID: uuid.NewString(), Owner: u.ID, Title: title, Content: content, Skill: in.Skill, Author: name}).Error
			}
			var post PromptPost
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&post, "id = ?", in.ID).Error; err != nil {
				return err
			}
			switch in.Action {
			case "delete":
				if post.Owner != u.ID {
					return ErrClassDenied
				}
				if err := tx.Where("post_id = ?", post.ID).Delete(&PromptReaction{}).Error; err != nil {
					return err
				}
				return tx.Delete(&post).Error
			case "like", "favorite":
				if in.Value == nil {
					return ErrPlatformInput
				}
				row := PromptReaction{PostID: post.ID, UserID: u.ID, Kind: in.Action}
				if *in.Value {
					return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error
				}
				return tx.Delete(&row).Error
			default:
				return ErrPlatformInput
			}
		})
		if err != nil {
			return nil, err
		}
	}
	var posts []PromptPost
	if err := q.Order("created_at DESC, id").Find(&posts).Error; err != nil {
		return nil, err
	}
	index := map[string]*PromptPost{}
	for i := range posts {
		posts[i].Mine = posts[i].Owner == u.ID
		index[posts[i].ID] = &posts[i]
	}
	var totals []struct {
		PostID, Kind string
		Total, Own   int
	}
	if err := q.Model(&PromptReaction{}).Select("post_id, kind, count(*) AS total, max(case when user_id = ? then 1 else 0 end) AS own", u.ID).Group("post_id, kind").Scan(&totals).Error; err != nil {
		return nil, err
	}
	for _, r := range totals {
		p := index[r.PostID]
		if p == nil {
			continue
		}
		if r.Kind == "like" {
			p.Likes = r.Total
			p.Liked = r.Own > 0
		} else {
			p.FavoriteCount = r.Total
			p.Favorited = r.Own > 0
		}
	}
	return posts, nil
}
