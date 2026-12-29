package store

import (
	"context"
	"encoding/json"
	"errors"
	"net/netip"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type IPBan struct {
	ID        string `gorm:"primaryKey;size:36" json:"id"`
	IP        string `gorm:"size:48;uniqueIndex" json:"ip"`
	Reason    string `json:"reason"`
	CreatedAt int64  `gorm:"autoCreateTime:milli" json:"createdAt"`
}

// ModelUsage deliberately stores no prompts, user input, keys, endpoints or responses.
type ModelUsage struct {
	RequestID string `gorm:"primaryKey;size:36"`
	UserID    uint64 `gorm:"index"`
	Operation string `gorm:"size:32"`
	Model     string `gorm:"size:200"`
	Tokens    int64
	ElapsedMS int64
	Success   bool
	Failure   string `gorm:"size:32"`
	CreatedAt time.Time
}

type Feedback struct {
	DeletedAt gorm.DeletedAt `json:"-"`
	Title     string         `json:"title"`
	ID        string         `gorm:"primaryKey;size:36" json:"id"`
	Owner     uint64         `gorm:"index" json:"-"`
	Category  string         `json:"category"`
	Content   string         `json:"content"`
	Status    string         `json:"status"`
	CreatedAt int64          `gorm:"autoCreateTime:milli" json:"createdAt"`
}
type Survey struct {
	DeletedAt    gorm.DeletedAt `json:"-"`
	PrepDuration string         `json:"prepDuration"`
	TargetBand   string         `json:"targetBand"`
	Ratings      map[string]int `gorm:"serializer:json" json:"ratings"`
	MostUseful   string         `json:"mostUseful"`
	Improvements string         `json:"improvements"`
	ID           string         `gorm:"primaryKey;size:36" json:"id"`
	Owner        uint64         `gorm:"index" json:"-"`
	Overall      int            `json:"overall"`
	Ease         int            `json:"ease"`
	Accuracy     int            `json:"accuracy"`
	Comment      string         `json:"comment"`
	CreatedAt    int64          `gorm:"autoCreateTime:milli" json:"createdAt"`
}
type PlatformCommand struct {
	LoginAt                                                   int64
	Amount                                                    int64
	Title, PrepDuration, TargetBand, MostUseful, Improvements string
	Ratings                                                   map[string]int
	Action, ID, IP, Key, Reason                               string
	Category, Content, Comment                                string
	Overall, Ease, Accuracy                                   int
}

var ErrPlatformInput = errors.New("invalid platform action")

func ChangePlatform(ctx context.Context, db *gorm.DB, codec *SecretCodec, u *User, cmd PlatformCommand) error {
	if u == nil || u.Status != StatusActive {
		return ErrClassDenied
	}
	q := db.WithContext(ctx)
	switch cmd.Action {
	case "feedback":
		text := strings.TrimSpace(cmd.Content)
		if len(text) > 8000 || text == "" || len(cmd.Title) > 200 {
			return ErrPlatformInput
		}
		switch cmd.Category {
		case "bug", "feature", "content", "other":
		default:
			return ErrPlatformInput
		}
		return q.Create(&Feedback{ID: uuid.NewString(), Owner: u.ID, Title: cmd.Title, Category: cmd.Category, Content: text, Status: "open"}).Error
	case "survey":
		if len(cmd.Comment) > 8000 || len(cmd.PrepDuration) > 100 || len(cmd.TargetBand) > 100 || len(cmd.MostUseful) > 2000 || len(cmd.Improvements) > 2000 || len(cmd.Ratings) > 16 {
			return ErrPlatformInput
		}
		for key, score := range cmd.Ratings {
			if len(key) > 100 || score < 1 || score > 5 {
				return ErrPlatformInput
			}
		}
		for _, score := range []int{cmd.Overall, cmd.Ease, cmd.Accuracy} {
			if score < 1 || score > 5 {
				return ErrPlatformInput
			}
		}
		return q.Create(&Survey{ID: uuid.NewString(), Owner: u.ID, Comment: strings.TrimSpace(cmd.Comment), Overall: cmd.Overall, Ease: cmd.Ease, Accuracy: cmd.Accuracy, PrepDuration: cmd.PrepDuration, TargetBand: cmd.TargetBand, MostUseful: cmd.MostUseful, Improvements: cmd.Improvements, Ratings: cmd.Ratings}).Error
	}
	if u.Role != RoleAdmin {
		return ErrClassDenied
	}
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	if len(cmd.Reason) > 500 {
		return ErrPlatformInput
	}
	return q.Transaction(func(tx *gorm.DB) error {
		audit := AuditLog{UserID: &u.ID, Action: "platform." + cmd.Action, CreatedAt: time.Now().UTC()}
		switch cmd.Action {
		case "ban":
			ip, err := netip.ParseAddr(strings.TrimSpace(cmd.IP))
			if err != nil || ip.Unmap().IsLoopback() || ip.Zone() != "" || !ip.IsGlobalUnicast() {
				return ErrPlatformInput
			}
			if cmd.Reason == "" {
				return ErrPlatformInput
			}
			if cmd.ID != "" {
				current, err := PlatformAddress(ctx, tx, u, cmd.ID)
				if err != nil {
					return err
				}
				if current.IP != ip.Unmap().String() || current.LoginAt != cmd.LoginAt {
					return ErrVersionConflict
				}
			}
			ban := IPBan{ID: uuid.NewString(), IP: ip.Unmap().String(), Reason: cmd.Reason}
			if err := tx.Create(&ban).Error; err != nil {
				return err
			}
			cmd.ID = ban.ID
		case "unban":
			res := tx.Where("id = ?", cmd.ID).Delete(&IPBan{})
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != 1 {
				return ErrPlatformInput
			}
		case "resolve", "reopen", "review":
			status := map[string]string{"resolve": "resolved", "reopen": "open", "review": "reviewing"}[cmd.Action]
			res := tx.Model(&Feedback{}).Where("id = ? AND status <> ?", cmd.ID, status).Update("status", status)
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected != 1 {
				return ErrPlatformInput
			}
		case "delete_feedback", "delete_survey":
			if _, err := uuid.Parse(cmd.ID); err != nil {
				return ErrPlatformInput
			}
			var entity any = &Feedback{}
			if cmd.Action == "delete_survey" {
				entity = &Survey{}
			}
			result := tx.Where("id = ?", cmd.ID).Delete(entity)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return ErrPlatformInput
			}
		case "credit":
			const maxAmount = 1<<53 - 1 // largest integer represented exactly by the web client
			if _, err := uuid.Parse(cmd.Key); err != nil || strings.TrimSpace(cmd.Reason) == "" ||
				cmd.Amount == 0 || cmd.Amount < -maxAmount || cmd.Amount > maxAmount {
				return ErrPlatformInput
			}
			var target User
			if err := tx.Where("public_id = ?", cmd.ID).Take(&target).Error; err != nil {
				return err
			}
			value, err := LoadStudy(ctx, tx, codec, target.ID, "wallet")
			if err != nil {
				return err
			}
			wallet, err := AccountWallet(ctx, tx, codec, target.ID, nil)
			if err != nil {
				return err
			}
			key := "admin:" + cmd.Key
			for _, row := range wallet.Transactions {
				if row.Key == key {
					return nil
				}
			}
			delta := max(cmd.Amount, -wallet.Balance)
			if wallet.Balance > maxAmount-delta {
				return ErrPlatformInput
			}
			wallet.Balance += delta
			balanceAfter := wallet.Balance
			wallet.Transactions = append([]Movement{{ID: uuid.NewString(), CreatedAt: time.Now().UnixMilli(), Source: "admin", BalanceAfter: &balanceAfter, Currency: "AT_COIN", Delta: delta, Reason: cmd.Reason, Key: key}}, wallet.Transactions...)
			value.Data, err = json.Marshal(wallet)
			if err != nil {
				return err
			}
			if err := SaveStudy(ctx, tx, codec, value); err != nil {
				return err
			}
			audit.TargetID = &target.ID
		default:
			return ErrPlatformInput
		}
		if cmd.Action != "credit" {
			detail, err := json.Marshal(map[string]string{"record": cmd.ID})
			if err != nil {
				return err
			}
			value := string(detail)
			audit.DetailJSON = &value
		}
		return tx.Create(&audit).Error
	})
}

type PlatformData struct {
	Feedback        []Feedback       `json:"feedbacks"`
	Surveys         []Survey         `json:"surveys"`
	Bans            []IPBan          `json:"bannedIps"`
	Instructors     []string         `json:"instructors"`
	Balances        map[string]int64 `json:"balances,omitempty"`
	Stats           map[string]int64 `json:"stats,omitempty"`
	ModelConfigured bool             `json:"modelConfigured"`
}

func ReadPlatform(ctx context.Context, db *gorm.DB, codec *SecretCodec, u *User, admin bool) (PlatformData, error) {
	var out PlatformData
	if u == nil || u.Status != StatusActive || admin && u.Role != RoleAdmin {
		return out, ErrClassDenied
	}
	q := db.WithContext(ctx)
	scope := q.Order("created_at DESC")
	if !admin {
		scope = scope.Where("owner = ?", u.ID)
	}
	if err := scope.Session(&gorm.Session{}).Find(&out.Feedback).Error; err != nil {
		return out, err
	}
	if err := scope.Session(&gorm.Session{}).Find(&out.Surveys).Error; err != nil {
		return out, err
	}
	history, err := boundSurveys(q, codec, u.ID, admin)
	if err != nil {
		return out, err
	}
	out.Surveys = append(out.Surveys, history...)
	sort.SliceStable(out.Surveys, func(i, j int) bool { return out.Surveys[i].CreatedAt > out.Surveys[j].CreatedAt })
	if !admin {
		return out, nil
	}
	if err := q.Order("created_at DESC").Find(&out.Bans).Error; err != nil {
		return out, err
	}
	if err := q.Model(&User{}).Where("id IN (?)", q.Model(&Instructor{}).Select("user_id")).Pluck("public_id", &out.Instructors).Error; err != nil {
		return out, err
	}
	out.Stats = map[string]int64{}
	var usage struct{ Calls, Tokens, Failures int64 }
	if err := q.Model(&ModelUsage{}).Select("COUNT(*) AS calls, COALESCE(SUM(tokens),0) AS tokens, COALESCE(SUM(CASE WHEN success THEN 0 ELSE 1 END),0) AS failures").Scan(&usage).Error; err != nil {
		return out, err
	}
	out.Stats["modelCalls"] = usage.Calls
	out.Stats["tokens"] = usage.Tokens
	out.Stats["modelFailures"] = usage.Failures
	var pending, legacyCalls int64
	if err := q.Model(&ClassEvent{}).Where("delivered_at IS NULL").Count(&pending).Error; err != nil {
		return out, err
	}
	if err := q.Model(&LegacyRecord{}).Where("collection = ?", "ai_generation_logs").Count(&legacyCalls).Error; err != nil {
		return out, err
	}
	out.Stats["pendingDeliveries"] = pending
	out.Stats["legacyCalls"] = legacyCalls
	for name, entity := range map[string]any{"users": &User{}, "classrooms": &Classroom{}, "assignments": &Assignment{}, "submissions": &Submission{}} {
		var count int64
		if err := q.Model(entity).Count(&count).Error; err != nil {
			return out, err
		}
		out.Stats[name] = count
	}
	out.Balances = map[string]int64{}
	var users []User
	if err := q.Select("id", "public_id").Find(&users).Error; err != nil {
		return out, err
	}
	for _, user := range users {
		w, err := AccountWallet(ctx, q, codec, user.ID, nil)
		if err != nil {
			return out, err
		}
		out.Balances[user.PublicID] = w.Balance
	}
	return out, nil
}
