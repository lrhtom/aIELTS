package store

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"io"
)

// A projection remains inaccessible to HTTP until the operator verifies the
// owner. Bind and seed both destination documents in a single transaction.
type LegacyProjection struct {
	Owner      uint64 `gorm:"primaryKey;autoIncrement:false"`
	Ciphertext string `gorm:"not null" json:"-"`
}

type accountProjection struct {
	ArchivedCash int                        `json:"archivedCash,omitempty"`
	Owner        uint64                     `json:"owner"`
	Learning     map[string]json.RawMessage `json:"learning"`
	Wallet       Wallet                     `json:"wallet"`
}

func (a accountProjection) verify(tx *gorm.DB, codec *SecretCodec) error {
	var source LegacyRecord
	if a.Owner == 0 {
		return errors.New("invalid owner")
	}
	if err := tx.Where("collection = ? AND source_id = ? AND owner = ?", "user_profiles", a.Owner, a.Owner).Take(&source).Error; err != nil {
		return err
	}
	raw, err := source.open(codec)
	if err != nil {
		return err
	}
	var profile struct {
		Balance *int64 `json:"at_balance"`
	}
	if json.Unmarshal(raw, &profile) != nil || profile.Balance == nil || *profile.Balance != a.Wallet.Balance {
		return errors.New("balance mismatch")
	}
	fields := map[string]string{"plans": "vocab_learning_plans", "notebooks": "vocabulary_notebooks", "customDecks": "custom_memory_decks", "markdownNotes": "markdown_notes"}
	if len(a.Learning) != len(fields)+2 || len(a.Learning["goals"]) == 0 || len(a.Learning["dailyStudySeconds"]) == 0 {
		return errors.New("invalid learning fields")
	}
	if a.ArchivedCash != 0 {
		var records []LegacyRecord
		if err := tx.Where("collection = ? AND owner = ?", "finance_transaction_records", a.Owner).Find(&records).Error; err != nil {
			return err
		}
		count := 0
		for _, record := range records {
			payload, err := record.open(codec)
			if err != nil {
				return err
			}
			var movement struct {
				Currency string
				Owner    uint64 `json:"user_id"`
			}
			if json.Unmarshal(payload, &movement) != nil || movement.Owner != a.Owner {
				return errors.New("invalid transaction owner")
			}
			if movement.Currency == "CNY" {
				count++
			}
		}
		if count != a.ArchivedCash {
			return errors.New("archived cash count mismatch")
		}
	}
	counts := map[string]int{"finance_transaction_records": len(a.Wallet.Transactions) + a.ArchivedCash, "user_items": len(a.Wallet.Backpack)}
	for key, collection := range fields {
		var items []json.RawMessage
		if json.Unmarshal(a.Learning[key], &items) != nil || items == nil {
			return errors.New("invalid projected list")
		}
		counts[collection] = len(items)
	}
	for collection, size := range counts {
		var n int64
		if err := tx.Model(&LegacyRecord{}).Where("collection = ? AND owner = ?", collection, a.Owner).Count(&n).Error; err != nil {
			return err
		}
		if n != int64(size) {
			return errors.New("account row count mismatch")
		}
	}
	return nil
}

func ProjectAccounts(ctx context.Context, db *gorm.DB, codec *SecretCodec, r io.Reader) (int, error) {
	var accounts []accountProjection
	decoder := json.NewDecoder(io.LimitReader(r, 128<<20))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&accounts) != nil || len(accounts) == 0 || decoder.Decode(new(any)) != io.EOF {
		return 0, errors.New("invalid account stream")
	}
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&LegacyRecord{}).Where("collection = ?", "user_profiles").Count(&count).Error; err != nil {
			return err
		}
		if count != int64(len(accounts)) {
			return errors.New("incomplete account batch")
		}
		seen := map[uint64]bool{}
		for _, a := range accounts {
			if seen[a.Owner] {
				return errors.New("duplicate projection")
			}
			seen[a.Owner] = true
			if err := a.verify(tx, codec); err != nil {
				return err
			}
			payload, err := json.Marshal(a)
			if err != nil {
				return err
			}
			var row LegacyProjection
			err = tx.Take(&row, "owner = ?", a.Owner).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				row.Owner = a.Owner
				row.Ciphertext, err = codec.Encrypt(string(payload))
				if err != nil {
					return err
				}
				if err = tx.Create(&row).Error; err != nil {
					return err
				}
				if err = tx.Take(&row, "owner = ?", a.Owner).Error; err != nil {
					return err
				}
			} else if err != nil {
				return err
			}
			plain, err := codec.Decrypt(row.Ciphertext)
			if err != nil || !bytes.Equal(payload, []byte(plain)) {
				return errors.New("projection readback mismatch")
			}
			if err := enrichLearning(tx, codec, &a); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return len(accounts), nil
}

func seedBoundAccount(ctx context.Context, tx *gorm.DB, codec *SecretCodec, owner, uid uint64) error {
	var row LegacyProjection
	if err := tx.Take(&row, "owner = ?", owner).Error; err != nil {
		return err
	}
	plain, err := codec.Decrypt(row.Ciphertext)
	if err != nil {
		return err
	}
	var a accountProjection
	if json.Unmarshal([]byte(plain), &a) != nil || a.Owner != owner {
		return errors.New("projection identity mismatch")
	}
	if err := a.verify(tx, codec); err != nil {
		return err
	}
	if err := enrichLearning(tx, codec, &a); err != nil {
		return err
	}
	for name, value := range map[string]any{"learning": a.Learning, "wallet": a.Wallet} {
		data, err := json.Marshal(value)
		if err != nil {
			return err
		}
		if err := SaveStudy(ctx, tx, codec, StudyValue{UserID: uid, Name: name, Data: data}); err != nil {
			return err
		}
	}
	return nil
}
