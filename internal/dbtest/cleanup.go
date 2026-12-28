// Package dbtest handles the lifetime of test-owned database connections.
package dbtest

import (
	"testing"

	"gorm.io/gorm"
)

// CloseAfterTest releases the pool before testing removes the temporary directory.
// Register immediately after opening so later cleanup functions can still use it.
func CloseAfterTest(t testing.TB, db *gorm.DB) {
	t.Helper()
	pool, err := db.DB()
	if err != nil {
		t.Fatalf("get test database pool: %v", err)
	}
	t.Cleanup(func() {
		if err := pool.Close(); err != nil {
			t.Errorf("close test database pool: %v", err)
		}
	})
}
