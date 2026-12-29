package ielts

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	amqp "github.com/rabbitmq/amqp091-go"
	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/store"
)

const receiptQueue = "aielts.class.receipts.v1"

// Deliver reconnects without holding SQL locks while the broker is down.
// Broker messages contain only a random event ID. They are safe to replay.
func Deliver(ctx context.Context, db *gorm.DB, url string, logger *slog.Logger) {
	for ctx.Err() == nil {
		if err := deliver(ctx, db, url); err != nil && ctx.Err() == nil {
			logger.Warn("class delivery interrupted; retry scheduled")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(3 * time.Second):
		}
	}
}

func deliver(ctx context.Context, db *gorm.DB, url string) error {
	conn, err := amqp.Dial(url)
	if err != nil {
		return err
	}
	defer conn.Close()
	publisher, err := conn.Channel()
	if err != nil {
		return err
	}
	worker, err := conn.Channel()
	if err != nil {
		return err
	}
	dead := receiptQueue + ".dead"
	if _, err := worker.QueueDeclare(dead, true, false, false, false, nil); err != nil {
		return err
	}
	args := amqp.Table{"x-dead-letter-exchange": "", "x-dead-letter-routing-key": dead, "x-queue-type": "quorum", "x-delivery-limit": int32(5)}
	if _, err := worker.QueueDeclare(receiptQueue, true, false, false, false, args); err != nil {
		return err
	}
	if err := worker.Qos(20, 0, false); err != nil {
		return err
	}
	msgs, err := worker.Consume(receiptQueue, "", false, false, false, false, nil)
	if err != nil {
		return err
	}
	if err := publisher.Confirm(false); err != nil {
		return err
	}
	returns := publisher.NotifyReturn(make(chan amqp.Return, 1))
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case msg, ok := <-msgs:
			if !ok {
				return errors.New("consumer closed")
			}
			id := string(msg.Body)
			if _, err := uuid.Parse(id); err != nil || id != msg.MessageId {
				if err := msg.Reject(false); err != nil {
					return err
				}
				continue
			}
			err := store.RecordReceipt(ctx, db, id)
			if err != nil {
				if e := msg.Nack(false, !errors.Is(err, gorm.ErrRecordNotFound)); e != nil {
					return e
				}
				if !errors.Is(err, gorm.ErrRecordNotFound) {
					return err
				}
			} else if err := msg.Ack(false); err != nil {
				return err
			}
		case <-ticker.C:
			var rows []store.ClassEvent
			if err := db.WithContext(ctx).Where("delivered_at IS NULL").Order("id").Limit(50).Find(&rows).Error; err != nil {
				return err
			}
			for _, row := range rows {
				msg := amqp.Publishing{DeliveryMode: amqp.Persistent, ContentType: "text/plain", MessageId: row.EventID, Body: []byte(row.EventID)}
				pending, err := publisher.PublishWithDeferredConfirmWithContext(ctx, "", receiptQueue, true, false, msg)
				if err != nil || pending == nil {
					return errors.New("publisher unavailable")
				}
				timeout, cancel := context.WithTimeout(ctx, 5*time.Second)
				confirmed, err := pending.WaitContext(timeout)
				cancel()
				if err != nil || !confirmed {
					return errors.New("confirmation missing")
				}
				select {
				case <-returns:
					return errors.New("unroutable receipt")
				default:
				}
				if err := db.WithContext(ctx).Model(&row).Where("delivered_at IS NULL").Update("delivered_at", time.Now().UTC()).Error; err != nil {
					return err
				}
			}
		}
	}
}
