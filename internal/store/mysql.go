package store

import (
	"context"
	"fmt"
	"time"

	driver "github.com/go-sql-driver/mysql"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

func mysqlDialect(dsn string) (gorm.Dialector, error) {
	cfg, err := driver.ParseDSN(dsn)
	if err != nil || cfg.DBName == "" || cfg.MultiStatements {
		return nil, fmt.Errorf("invalid MySQL DSN: require a database and single statements")
	}
	cfg.ParseTime = true
	cfg.Loc = time.UTC
	cfg.ClientFoundRows = false
	if cfg.Params == nil {
		cfg.Params = make(map[string]string)
	}
	cfg.Params["charset"] = "utf8mb4"
	cfg.Params["time_zone"] = "'+00:00'"
	precision := 6
	base := mysql.New(mysql.Config{DSNConfig: cfg, DefaultDatetimePrecision: &precision})
	return indexedMySQL{base.(*mysql.Dialector)}, nil
}

// The driver handles INDEX but misses UNIQUEINDEX on strings. Only bound
// indexed fields on MySQL. Free text and other drivers keep their native types.
type indexedMySQL struct{ *mysql.Dialector }

func (d indexedMySQL) Migrator(db *gorm.DB) gorm.Migrator {
	m := d.Dialector.Migrator(db).(mysql.Migrator)
	m.Migrator.Config.Dialector = d
	return m
}

func (d indexedMySQL) DataTypeOf(field *schema.Field) string {
	if field.DataType == schema.String && field.Size == 0 && field.TagSettings["UNIQUEINDEX"] != "" {
		return "varchar(383)"
	}
	return d.Dialector.DataTypeOf(field)
}

// MySQL DDL implicitly commits. A connection-scoped lock protects both additive
// passes and the restartable version steps, including their commits.
func syncMySQL(ctx context.Context, db *gorm.DB, migrations []Migration) (int, error) {
	var count int
	err := db.WithContext(ctx).Connection(func(conn *gorm.DB) error {
		var acquired int
		const lock = "SHA2(CONCAT('aielts-sync:', DATABASE()), 256)"
		if err := conn.Raw("SELECT GET_LOCK(" + lock + ", 60)").Scan(&acquired).Error; err != nil {
			return fmt.Errorf("lock MySQL schema: %w", err)
		}
		if acquired != 1 {
			return fmt.Errorf("timed out waiting for MySQL schema lock")
		}
		defer conn.WithContext(context.WithoutCancel(ctx)).Exec("SELECT RELEASE_LOCK(" + lock + ")")
		var err error
		count, err = syncSchema(ctx, conn, migrations)
		return err
	})
	return count, err
}
