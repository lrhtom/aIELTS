package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
)

// Historical cash transactions are read-only. They never enter the AT ledger,
// the purchase path, tutor observations or the writable learning document.
type ActivityArchive struct {
	Days  map[string]ActivityCounts `json:"days"`
	Cash  []ArchivedCash            `json:"cash"`
	After map[string]int64          `json:"after"`
}
type ActivityCounts struct {
	Practice  int `json:"practice_count"`
	Listening int `json:"listening_count"`
	Reading   int `json:"reading_count"`
	Writing   int `json:"writing_count"`
	Speaking  int `json:"speaking_count"`
	Vocab     int `json:"vocab_count"`
}
type ArchivedCash struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	Delta     int64  `json:"deltaCents"`
	Balance   int64  `json:"balanceCents"`
	Reason    string `json:"reason"`
}

// Parse the old decimal(12,2) strings and JSON numbers without float rounding.
func legacyCents(value json.Number) (int64, error) {
	s := string(value)
	digits, negative := strings.CutPrefix(s, "-")
	whole, fraction, dot := strings.Cut(digits, ".")
	if len(whole) == 0 || len(whole) > 10 || len(fraction) > 2 || dot && len(fraction) == 0 {
		return 0, errors.New("invalid transaction precision")
	}
	for _, r := range whole + fraction {
		if r < '0' || r > '9' {
			return 0, errors.New("invalid transaction digit")
		}
	}
	n, err := strconv.ParseInt(whole+(fraction + "00")[:2], 10, 64)
	if negative {
		n = -n
	}
	return n, err
}

func LoadActivityArchive(ctx context.Context, db *gorm.DB, codec *SecretCodec, uid uint64) (ActivityArchive, error) {
	out := ActivityArchive{Days: map[string]ActivityCounts{}, Cash: []ArchivedCash{}, After: map[string]int64{}}
	if uid == 0 {
		return ActivityArchive{}, gorm.ErrRecordNotFound
	}
	owners := db.Model(&LegacyBinding{}).Select("owner").Where("user_id = ?", uid)
	var rows []LegacyRecord
	if err := db.WithContext(ctx).Where("owner IN (?) AND collection IN ?", owners, []string{"user_daily_stats", "finance_transaction_records"}).Order("source_id DESC").Find(&rows).Error; err != nil {
		return ActivityArchive{}, err
	}
	for _, row := range rows {
		body, err := row.open(codec)
		if err != nil {
			return ActivityArchive{}, err
		}
		var raw struct {
			ActivityCounts
			ID       uint64      `json:"id"`
			Owner    uint64      `json:"user_id"`
			Date     string      `json:"date"`
			Currency string      `json:"currency"`
			Amount   json.Number `json:"amount"`
			After    json.Number `json:"balance_after"`
			Reason   string      `json:"description"`
			Created  string      `json:"created_at"`
		}
		if json.Unmarshal(body, &raw) != nil || raw.Owner != row.Owner || raw.ID != row.SourceID {
			return ActivityArchive{}, errors.New("invalid historical activity identity")
		}
		if row.Collection == "user_daily_stats" {
			if _, err := time.Parse(time.DateOnly, raw.Date); err != nil {
				return ActivityArchive{}, err
			}
			out.Days[raw.Date] = raw.ActivityCounts
			continue
		}
		id := fmt.Sprintf("legacy-%d", row.SourceID)
		if raw.Currency == "AT_COIN" && raw.After == "" {
			continue
		}
		balance, err := legacyCents(raw.After)
		if err != nil {
			return ActivityArchive{}, err
		}
		switch raw.Currency {
		case "AT_COIN":
			if balance%100 == 0 {
				out.After[id] = balance / 100
			}
		case "CNY":
			amount, err := legacyCents(raw.Amount)
			at := legacyTime(raw.Created)
			if err != nil || at == 0 {
				return ActivityArchive{}, errors.New("invalid archived cash transaction")
			}
			out.Cash = append(out.Cash, ArchivedCash{ID: id, CreatedAt: at, Delta: amount, Balance: balance, Reason: raw.Reason})
		}
	}
	return out, nil
}
