package ielts

import (
	"context"
	"io"
	"log/slog"
	"os"
	"sort"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// Only run against a dedicated empty integration database and broker.
func TestIELTSReliableDelivery(t *testing.T) {
	dsn := os.Getenv("TEST_MYSQL_DSN")
	endpoint := os.Getenv("TEST_AMQP_URL")
	if dsn == "" || endpoint == "" {
		t.Skip("requires dedicated MySQL and AMQP")
	}
	ctx := t.Context()
	db, err := store.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	defer pool.Close()
	pool.SetMaxOpenConns(14)
	if _, err := store.Sync(ctx, db, store.BuiltinMigrations); err != nil {
		t.Fatal(err)
	}
	n := uint64(time.Now().UnixNano())
	teacher := store.User{ID: n, PublicID: uuid.NewString(), Status: store.StatusActive}
	if err := db.Create(&store.Instructor{UserID: n}).Error; err != nil {
		t.Fatal(err)
	}
	if err := store.ChangeClass(ctx, db, &teacher, store.ClassCommand{Action: "create", Name: "Integration"}); err != nil {
		t.Fatal(err)
	}
	rooms, err := store.Classes(ctx, db, &teacher, true)
	if err != nil || len(rooms) != 1 {
		t.Fatal(err)
	}
	room := rooms[0]
	var students []store.User
	for i := range 100 {
		u := store.User{ID: n + uint64(i) + 1, PublicID: uuid.NewString(), Status: store.StatusActive}
		students = append(students, u)
		if err := store.ChangeClass(ctx, db, &u, store.ClassCommand{Action: "join", Code: room.InviteCode}); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.ChangeClass(ctx, db, &teacher, store.ClassCommand{Action: "resource", ClassID: room.ID, Name: "Task", Skill: "writing"}); err != nil {
		t.Fatal(err)
	}
	rooms, err = store.Classes(ctx, db, &teacher, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.ChangeClass(ctx, db, &teacher, store.ClassCommand{Action: "assign", Name: "Task", ClassID: room.ID, ResourceID: rooms[0].Resources[0].ID, MaxAttempts: 1, DueAt: time.Now().Add(time.Hour).UnixMilli()}); err != nil {
		t.Fatal(err)
	}
	rooms, err = store.Classes(ctx, db, &teacher, true)
	if err != nil {
		t.Fatal(err)
	}
	a := rooms[0].Assignments[0]
	cmd := store.ClassCommand{Action: "submit", ClassID: room.ID, AssignmentID: a.ID, AttemptNo: 1, Content: "Synthetic response"}
	for batch := range 2 {
		type result struct {
			duration time.Duration
			err      error
		}
		done := make(chan result, 50)
		for _, u := range students[batch*50 : (batch+1)*50] {
			go func() {
				start := time.Now()
				err := store.ChangeClass(ctx, db, &u, cmd)
				done <- result{time.Since(start), err}
			}()
		}
		var timings []time.Duration
		for range 50 {
			res := <-done
			if res.err != nil {
				t.Fatal(res.err)
			}
			timings = append(timings, res.duration)
		}
		sort.Slice(timings, func(i, j int) bool { return timings[i] < timings[j] })
		t.Logf("50 concurrent database submissions, p95 %v", timings[47])
	}
	for _, u := range students[:20] {
		if err := store.ChangeClass(ctx, db, &u, cmd); err != nil {
			t.Fatal(err)
		}
	}
	var events []store.ClassEvent
	if err := db.Where("classroom_id = ? AND delivered_at IS NULL", room.ID).Find(&events).Error; err != nil || len(events) != 100 {
		t.Fatalf("outbox %d %v", len(events), err)
	}
	ids := make([]string, len(events))
	for i, e := range events {
		ids[i] = e.EventID
	}
	workerCtx, stop := context.WithCancel(ctx)
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		Deliver(workerCtx, db, endpoint, slog.New(slog.NewTextHandler(io.Discard, nil)))
	}()
	defer func() { stop(); <-finished }()
	deadline := time.Now().Add(60 * time.Second)
	if os.Getenv("TEST_BROKER_RECOVERY") == "1" {
		deadline = time.Now().Add(10 * time.Minute)
		t.Log("outbox durable, waiting for broker recovery")
	}
	for phase := range 2 {
		for {
			var outstanding, count int64
			if err := db.Model(&store.ClassEvent{}).Where("classroom_id = ? AND delivered_at IS NULL", room.ID).Count(&outstanding).Error; err != nil {
				t.Fatal(err)
			}
			if err := db.Model(&store.ClassReceipt{}).Where("event_id IN ?", ids).Count(&count).Error; err != nil {
				t.Fatal(err)
			}
			var delivered int64
			if err := db.Model(&store.ClassReceipt{}).Where("event_id IN ? AND deliveries >= ?", ids[:20], phase+1).Count(&delivered).Error; err != nil {
				t.Fatal(err)
			}
			if outstanding == 0 && count == 100 && delivered == 20 {
				t.Logf("phase %d: 100 unique receipts, all requested confirmations received", phase)
				break
			}
			if time.Now().After(deadline) {
				t.Fatalf("pending=%d count=%d", outstanding, count)
			}
			time.Sleep(200 * time.Millisecond)
		}
		if phase == 0 {
			if err := db.Model(&store.ClassEvent{}).Where("event_id IN ?", ids[:20]).Update("delivered_at", nil).Error; err != nil {
				t.Fatal(err)
			}
		}
	}
}
