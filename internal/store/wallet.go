package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type Wallet struct {
	Balance      int64      `json:"atBalance"`
	Transactions []Movement `json:"transactions"`
	Checkins     []Checkin  `json:"checkins"`
	Backpack     []Stock    `json:"backpack"`
}
type Stock struct {
	Type  string `json:"itemType"`
	Count int    `json:"count"`
}
type Checkin struct {
	Date   string `json:"date"`
	Makeup bool   `json:"makeup"`
	Bonus  int64  `json:"bonus"`
}
type Movement struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	Currency  string `json:"currency"`
	Delta     int64  `json:"delta"`
	Reason    string `json:"reason"`
	Key       string `json:"idempotencyKey"`
	Source    string `json:"source"`
}
type WalletCommand struct {
	Action string `json:"action"`
	Date   string `json:"date"`
	Key    string `json:"key"`
	Items  []struct {
		ID       string `json:"productId"`
		Quantity int    `json:"quantity"`
	} `json:"items"`
}

var ErrWalletInput = errors.New("invalid wallet transaction")

func checkinBonus(streak int) int64 {
	bonus := int64(1000)
	for days, extra := range map[int]int64{7: 10000, 30: 30000, 100: 100000, 365: 1000000, 1000: 10000000} {
		if streak%days == 0 {
			bonus += extra
		}
	}
	return bonus
}
func (w *Wallet) makeupCards() *Stock {
	for i := range w.Backpack {
		if w.Backpack[i].Type == "MAKEUP_CARD" {
			return &w.Backpack[i]
		}
	}
	w.Backpack = append(w.Backpack, Stock{Type: "MAKEUP_CARD"})
	return &w.Backpack[len(w.Backpack)-1]
}
func (w *Wallet) apply(cmd WalletCommand, now time.Time) (bool, error) {
	m := Movement{ID: uuid.NewString(), CreatedAt: now.UnixMilli(), Currency: "AT_COIN", Source: cmd.Action}
	switch cmd.Action {
	case "checkin", "makeup":
		today := now.Format(time.DateOnly)
		date, err := time.ParseInLocation(time.DateOnly, cmd.Date, now.Location())
		makeup := cmd.Action == "makeup"
		if err != nil || (!makeup && cmd.Date != today) || (makeup && (cmd.Date >= today || cmd.Date < now.AddDate(0, 0, -7).Format(time.DateOnly))) {
			return false, ErrWalletInput
		}
		days := make(map[string]bool, len(w.Checkins))
		for _, day := range w.Checkins {
			days[day.Date] = true
		}
		if days[cmd.Date] {
			return false, nil
		}
		m.Key = cmd.Action + ":" + cmd.Date
		if makeup {
			cards := w.makeupCards()
			if cards.Count <= 0 {
				return false, ErrWalletInput
			}
			cards.Count--
			m.Delta = 1000
			m.Reason = "Makeup check-in " + cmd.Date
		} else {
			streak := 1
			for days[date.AddDate(0, 0, -streak).Format(time.DateOnly)] {
				streak++
			}
			m.Delta = checkinBonus(streak)
			if streak%30 == 0 {
				w.makeupCards().Count++
			}
			m.Reason = "Daily check-in " + today
		}
		w.Checkins = append(w.Checkins, Checkin{cmd.Date, makeup, m.Delta})
	case "store":
		if _, err := uuid.Parse(cmd.Key); err != nil || len(cmd.Items) != 1 {
			return false, ErrWalletInput
		}
		item := cmd.Items[0]
		if item.ID != "store-5" || item.Quantity <= 0 || item.Quantity > 100 {
			return false, ErrWalletInput
		}
		m.Delta = -10000 * int64(item.Quantity)
		m.Key = "store:" + cmd.Key
		for _, entry := range w.Transactions {
			if entry.Key == m.Key {
				if entry.Delta != m.Delta {
					return false, ErrWalletInput
				}
				return false, nil
			}
		}
		if w.Balance+m.Delta < 0 {
			return false, ErrWalletInput
		}
		w.makeupCards().Count += item.Quantity
		m.Reason = "Makeup Card"
	default:
		return false, ErrWalletInput
	}
	w.Balance += m.Delta
	w.Transactions = append([]Movement{m}, w.Transactions...)
	return true, nil
}

// ReadWallet never initializes or modifies a document, even on first access.
func ReadWallet(ctx context.Context, db *gorm.DB, codec *SecretCodec, uid uint64) (Wallet, error) {
	w, _, err := loadWallet(ctx, db, codec, uid)
	return w, err
}

func loadWallet(ctx context.Context, db *gorm.DB, codec *SecretCodec, uid uint64) (Wallet, StudyValue, error) {
	doc, err := LoadStudy(ctx, db, codec, uid, "wallet")
	if err != nil {
		return Wallet{}, doc, err
	}
	w := Wallet{Balance: 10000, Backpack: []Stock{}, Transactions: []Movement{}, Checkins: []Checkin{}}
	if doc.Revision > 0 {
		if err := json.Unmarshal(doc.Data, &w); err != nil {
			return Wallet{}, doc, err
		}
	}
	return w, doc, nil
}

// The encrypted balance, inventory and ledger share one conditional write.
// Replaying the same operation never repeats a debit or reward.
func AccountWallet(ctx context.Context, db *gorm.DB, codec *SecretCodec, uid uint64, cmd *WalletCommand) (Wallet, error) {
	for range 4 {
		w, doc, err := loadWallet(ctx, db, codec, uid)
		if err != nil {
			return Wallet{}, err
		}
		if cmd == nil {
			return w, nil
		}
		changed, err := w.apply(*cmd, time.Now())
		if err != nil || !changed {
			return w, err
		}
		doc.Data, err = json.Marshal(w)
		if err != nil {
			return Wallet{}, err
		}
		err = SaveStudy(ctx, db, codec, doc)
		if errors.Is(err, ErrVersionConflict) {
			continue
		}
		return w, err
	}
	return Wallet{}, ErrVersionConflict
}
