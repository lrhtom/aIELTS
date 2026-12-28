package store

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"time"

	"gorm.io/gorm"
)

// Exactly one source snapshot is allowed. A newer snapshot needs an explicit
// reconciliation policy before it can replace data already bound to users.
type LegacyBatch struct {
	ID        uint64 `gorm:"primaryKey;autoIncrement:false"`
	Digest    string `gorm:"size:64;not null"`
	Count     int    `gorm:"not null"`
	CreatedAt time.Time
}

type LegacyRecord struct {
	Collection string `gorm:"primaryKey;size:64;index:idx_legacy_owner,priority:2"`
	SourceID   uint64 `gorm:"primaryKey;autoIncrement:false"`
	Owner      uint64 `gorm:"index:idx_legacy_owner,priority:1;not null"`
	Ciphertext string `gorm:"not null" json:"-"`
}

type LegacyBinding struct {
	Owner     uint64 `gorm:"primaryKey;autoIncrement:false"`
	UserID    uint64 `gorm:"uniqueIndex;not null"`
	CreatedAt time.Time
}

type legacyEnvelope struct {
	Collection string          `json:"collection"`
	SourceID   uint64          `json:"id"`
	Owner      uint64          `json:"owner"`
	Payload    json.RawMessage `json:"payload"`
}

var collectionName = regexp.MustCompile("^[a-z][a-z0-9_]{0,63}$")

func (r LegacyRecord) open(codec *SecretCodec) (json.RawMessage, error) {
	if codec == nil {
		return nil, ErrSecretKeyInvalid
	}
	plain, err := codec.Decrypt(r.Ciphertext)
	if err != nil {
		return nil, fmt.Errorf("decrypt legacy record: %w", err)
	}
	var e legacyEnvelope
	if json.Unmarshal([]byte(plain), &e) != nil || e.Owner != r.Owner || e.SourceID != r.SourceID || e.Collection != r.Collection {
		return nil, errors.New("legacy record identity mismatch")
	}
	return e.Payload, nil
}

// ImportLegacy consumes a deterministic JSON-lines stream sorted by collection
// and numeric id. No plaintext payload is sent to SQL or logged. Replays check
// the input and every stored row, including media, without writing twice.
func ImportLegacy(ctx context.Context, db *gorm.DB, codec *SecretCodec, src io.Reader) (int, error) {
	if codec == nil {
		return 0, ErrSecretKeyInvalid
	}
	scanner := bufio.NewScanner(src)
	scanner.Buffer(make([]byte, 65536), 16<<20)
	var counts map[string]int
	if !scanner.Scan() || json.Unmarshal(scanner.Bytes(), &counts) != nil || counts["user_profiles"] < 1 {
		return 0, errors.New("invalid legacy manifest")
	}
	expected := 0
	for k, n := range counts {
		if !collectionName.MatchString(k) || n < 0 {
			return 0, errors.New("invalid collection")
		}
		expected += n
	}
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var batch LegacyBatch
		err := tx.Where("id = ?", 1).Take(&batch).Error
		replay := err == nil
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if !replay {
			batch = LegacyBatch{ID: 1, Count: expected}
			if err := tx.Create(&batch).Error; err != nil {
				return err
			}
		}
		owners := make(map[uint64]bool)
		used := make(map[uint64]bool)
		input := sha256.New()
		rows := make([]LegacyRecord, 0, 100)
		flush := func() error {
			if len(rows) == 0 {
				return nil
			}
			if err := tx.Create(&rows).Error; err != nil {
				return fmt.Errorf("insert legacy rows: %w", err)
			}
			rows = rows[:0]
			return nil
		}
		var previous string
		var lastID uint64
		for scanner.Scan() {
			if err := ctx.Err(); err != nil {
				return err
			}
			var e legacyEnvelope
			if json.Unmarshal(scanner.Bytes(), &e) != nil || counts[e.Collection] <= 0 || e.SourceID == 0 || len(e.Payload) == 0 || e.Payload[0] != '{' {
				return errors.New("invalid legacy record")
			}
			if e.Collection < previous || (e.Collection == previous && e.SourceID <= lastID) {
				return errors.New("legacy records out of order")
			}
			previous, lastID = e.Collection, e.SourceID
			counts[e.Collection]--
			var identity struct {
				ID     uint64  `json:"id"`
				UserID *uint64 `json:"user_id"`
			}
			if json.Unmarshal(e.Payload, &identity) != nil || identity.ID != e.SourceID || (identity.UserID != nil && *identity.UserID != e.Owner) {
				return errors.New("legacy source identity mismatch")
			}
			if e.Collection == "user_profiles" {
				if e.Owner != e.SourceID {
					return errors.New("invalid legacy owner")
				}
				owners[e.Owner] = true
			}
			if e.Collection == "writing_service_records" && (identity.UserID == nil || e.Owner == 0) {
				return errors.New("missing writing owner")
			}
			if e.Owner != 0 {
				used[e.Owner] = true
			}
			data, err := json.Marshal(e)
			if err != nil {
				return err
			}
			input.Write(data)
			if replay {
				continue
			}
			sealed, err := codec.Encrypt(string(data))
			if err != nil {
				return err
			}
			rows = append(rows, LegacyRecord{Collection: e.Collection, SourceID: e.SourceID, Owner: e.Owner, Ciphertext: sealed})
			if len(rows) == cap(rows) || e.Collection == "media_assets" {
				if err := flush(); err != nil {
					return err
				}
			}
		}
		if err := scanner.Err(); err != nil {
			return err
		}
		if err := flush(); err != nil {
			return err
		}
		for _, n := range counts {
			if n != 0 {
				return errors.New("incomplete legacy batch")
			}
		}
		for uid := range used {
			if !owners[uid] {
				return errors.New("orphan legacy record")
			}
		}
		digest := fmt.Sprintf("%x", input.Sum(nil))
		if replay && (batch.Digest != digest || batch.Count != expected) {
			return errors.New("different legacy batch already exists")
		}
		if err := verifyLegacy(tx, codec, digest, expected); err != nil {
			return err
		}
		if replay {
			return nil
		}
		return tx.Model(&batch).Update("digest", digest).Error
	})
	if err != nil {
		return 0, fmt.Errorf("import legacy batch: %w", err)
	}
	return expected, nil
}

func verifyLegacy(tx *gorm.DB, codec *SecretCodec, digest string, expected int) error {
	rows, err := tx.Model(&LegacyRecord{}).Order("collection, source_id").Rows()
	if err != nil {
		return err
	}
	defer rows.Close()
	hash := sha256.New()
	count := 0
	for rows.Next() {
		var r LegacyRecord
		if err := tx.ScanRows(rows, &r); err != nil {
			return err
		}
		payload, err := r.open(codec)
		if err != nil {
			return err
		}
		data, err := json.Marshal(legacyEnvelope{r.Collection, r.SourceID, r.Owner, payload})
		if err != nil {
			return err
		}
		hash.Write(data)
		count++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if count != expected || fmt.Sprintf("%x", hash.Sum(nil)) != digest {
		return errors.New("legacy readback mismatch")
	}
	return nil
}

// BindLegacy is an offline operator action after identity verification. Neither
// username similarity nor equality of source and target numeric IDs is proof.
func BindLegacy(ctx context.Context, db *gorm.DB, codec *SecretCodec, owner uint64, publicID string) error {
	if owner == 0 || publicID == "" {
		return errors.New("missing account mapping")
	}
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var profile LegacyRecord
		if err := tx.Where("collection = ? AND source_id = ? AND owner = ?", "user_profiles", owner, owner).Take(&profile).Error; err != nil {
			return err
		}
		payload, err := profile.open(codec)
		if err != nil {
			return err
		}
		var user User
		if err := tx.Where("public_id = ? AND status = ?", publicID, StatusActive).Take(&user).Error; err != nil {
			return err
		}
		if user.PublicID != publicID {
			return errors.New("invalid account identifier")
		}
		if err := tx.Create(&LegacyBinding{Owner: owner, UserID: user.ID}).Error; err != nil {
			return fmt.Errorf("bind legacy account: %w", err)
		}
		var fields map[string]json.RawMessage
		if json.Unmarshal(payload, &fields) != nil {
			return errors.New("invalid profile data")
		}
		if _, ok := fields["at_balance"]; ok {
			if err := seedBoundAccount(ctx, tx, codec, owner, user.ID); err != nil {
				return fmt.Errorf("initialize account (existing data requires reconciliation): %w", err)
			}
		}
		return tx.Create(&AuditLog{UserID: &user.ID, Action: "legacy.bind", TargetID: &owner, CreatedAt: time.Now().UTC()}).Error
	})
}
