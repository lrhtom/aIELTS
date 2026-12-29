// Command aielts-worker delivers classroom receipts from the SQL outbox.
package main

import (
	"context"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
	"log"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	endpoint := os.Getenv("AIELTS_AMQP_URL")
	if endpoint == "" || os.Getenv("DB_DRIVER") != "mysql" {
		log.Fatal("DB_DRIVER=mysql and AIELTS_AMQP_URL are required")
	}
	db, err := store.Open("mysql", os.Getenv("DB_DSN"))
	if err != nil {
		log.Fatal("database connection failed")
	}
	pool, err := db.DB()
	if err != nil {
		log.Fatal("database unavailable")
	}
	defer pool.Close()
	ielts.Deliver(ctx, db, endpoint, slog.Default())
}
