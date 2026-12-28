package store

import (
	"strings"
	"testing"
)

func TestLegacyReadbackAndRollback(t *testing.T) {
	const data = `{"user_profiles":1,"markdown_notes":1}
{"collection":"markdown_notes","id":4,"owner":7,"payload":{"id":4,"user_id":7,"title":"Private content"}}
{"collection":"user_profiles","id":7,"owner":7,"payload":{"id":7}}
`
	for driver, db := range testDatabases(t) {
		t.Run(driver, func(t *testing.T) {
			if driver == "sqlite" {
				pool, err := db.DB()
				if err != nil {
					t.Fatal(err)
				}
				defer pool.Close()
			}
			ctx := t.Context()
			if err := AutoMigrate(ctx, db); err != nil {
				t.Fatal(err)
			}
			codec := testCodec(t, 1)
			for _, invalid := range []string{
				strings.Replace(data, `"user_profiles":1`, `"user_profiles":2`, 1),
				strings.Replace(data, `"user_id":7`, `"user_id":8`, 1),
				strings.Replace(data, `"owner":7`, `"owner":9`, 1),
				strings.Replace(data, `"id":7,"owner":7,"payload":{"id":7}`, `"id":8,"owner":8,"payload":{"id":8}`, 1),
			} {
				if _, err := ImportLegacy(ctx, db, codec, strings.NewReader(invalid)); err == nil {
					t.Fatal("accepted invalid batch")
				}
				for _, model := range []any{&LegacyBatch{}, &LegacyRecord{}} {
					var n int64
					if err := db.Model(model).Count(&n).Error; err != nil || n != 0 {
						t.Fatalf("rollback: %d %v", n, err)
					}
				}
			}
			for range 2 {
				n, err := ImportLegacy(ctx, db, codec, strings.NewReader(data))
				if n != 2 || err != nil {
					t.Fatalf("import: %d %v", n, err)
				}
			}
			changed := strings.Replace(data, "Private content", "Other content", 1)
			if _, err := ImportLegacy(ctx, db, codec, strings.NewReader(changed)); err == nil {
				t.Fatal("accepted changed batch")
			}
			if _, err := ImportLegacy(ctx, db, testCodec(t, 2), strings.NewReader(data)); err == nil {
				t.Fatal("accepted incorrect key")
			}
			var record LegacyRecord
			if err := db.Where("source_id = ?", 4).First(&record).Error; err != nil {
				t.Fatal(err)
			}
			if strings.Contains(record.Ciphertext, "Private content") {
				t.Fatal("found plaintext")
			}
			if err := db.Model(&record).Update("owner", 8).Error; err != nil {
				t.Fatal(err)
			}
			if _, err := ImportLegacy(ctx, db, codec, strings.NewReader(data)); err == nil {
				t.Fatal("accepted modified owner")
			}
		})
	}
}
