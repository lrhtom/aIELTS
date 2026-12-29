package web

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"sort"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/dbtest"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// Exercises the full HTTP handler stack with 50 distinct signed sessions.
// Use a disposable MySQL integration database, never an application database.
func TestIELTSClassroomBurst(t *testing.T) {
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("requires dedicated MySQL")
	}
	ctx := t.Context()
	db, err := store.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	dbtest.CloseAfterTest(t, db)
	pool, _ := db.DB()
	pool.SetMaxOpenConns(16)
	if _, err := store.Sync(ctx, db, store.BuiltinMigrations); err != nil {
		t.Fatal(err)
	}
	users := store.NewUserStore(db)
	sessions, err := auth.NewSessionManager(users, store.NewSessionStore(db), auth.SessionConfig{Secret: testSessionSecret})
	if err != nil {
		t.Fatal(err)
	}
	srv, err := New("127.0.0.1:0", Deps{DB: db, Users: users, Sessions: sessions, Logger: discardLogger(),
		SchemaVersion: func(ctx context.Context) (int, error) { return store.CurrentVersion(ctx, db) }})
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(srv.Handler())
	defer server.Close()
	createUser := func() *store.User {
		name := "test" + uuid.NewString()[:12]
		user := &store.User{Username: name, Email: name + "@example.invalid", Role: store.RoleUser, Status: store.StatusActive}
		if err := users.Create(ctx, user); err != nil {
			t.Fatal(err)
		}
		return user
	}
	teacher := createUser()
	if err := db.Create(&store.Instructor{UserID: teacher.ID}).Error; err != nil {
		t.Fatal(err)
	}
	change := func(u *store.User, command store.ClassCommand) {
		if err := store.ChangeClass(ctx, db, u, command); err != nil {
			t.Fatal(err)
		}
	}
	getRoom := func() store.Classroom {
		list, err := store.Classes(ctx, db, teacher, true)
		if err != nil || len(list) != 1 {
			t.Fatalf("room count %d: %v", len(list), err)
		}
		return list[0]
	}
	change(teacher, store.ClassCommand{Action: "create", Name: "Burst"})
	room := getRoom()
	type student struct {
		id     string
		csrf   string
		cookie *http.Cookie
	}
	var learners []student
	for range 50 {
		u := createUser()
		change(u, store.ClassCommand{Action: "join", Code: room.InviteCode})
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
		session, err := sessions.StartSession(ctx, c, u.ID)
		if err != nil {
			t.Fatal(err)
		}
		learners = append(learners, student{u.PublicID, session.CSRFToken, rec.Result().Cookies()[0]})
	}
	change(teacher, store.ClassCommand{Action: "assign", Name: "Task", ClassID: room.ID, MaxAttempts: 1, DueAt: time.Now().Add(time.Hour).UnixMilli()})
	work := getRoom().Assignments[0]
	body, err := json.Marshal(store.ClassCommand{Action: "submit", ClassID: room.ID, AssignmentID: work.ID, AttemptNo: 1, Content: "Synthetic answer"})
	if err != nil {
		t.Fatal(err)
	}
	type result struct {
		user    student
		elapsed time.Duration
		id      string
		err     error
	}
	client := http.Client{Timeout: 10 * time.Second}
	submit := func(u student) (string, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, server.URL+"/api/v1/classes", bytes.NewReader(body))
		if err != nil {
			return "", err
		}
		req.AddCookie(u.cookie)
		req.Header.Set(auth.CSRFHeaderName, u.csrf)
		req.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(req)
		if err != nil {
			return "", err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return "", fmt.Errorf("HTTP status %d", resp.StatusCode)
		}
		var view struct{ Classes []store.Classroom }
		if err := json.NewDecoder(resp.Body).Decode(&view); err != nil {
			return "", err
		}
		if len(view.Classes) != 1 || len(view.Classes[0].Assignments) != 1 {
			return "", fmt.Errorf("invalid classroom view")
		}
		receipts := view.Classes[0].Assignments[0].Submissions
		if len(receipts) != 1 || receipts[0].StudentID != u.id || receipts[0].ID == "" {
			return "", fmt.Errorf("missing or cross-account receipt")
		}
		return receipts[0].ID, nil
	}
	results := make(chan result, len(learners))
	for _, u := range learners {
		go func() {
			start := time.Now()
			id, err := submit(u)
			results <- result{u, time.Since(start), id, err}
		}()
	}
	var completed []result
	var timings []time.Duration
	seen := map[string]bool{}
	for range learners {
		r := <-results
		if r.err != nil || seen[r.id] {
			t.Errorf("missing or repeated receipt: %v", r.err)
		}
		seen[r.id] = true
		completed = append(completed, r)
		timings = append(timings, r.elapsed)
	}
	if t.Failed() {
		return
	}
	sort.Slice(timings, func(i, j int) bool { return timings[i] < timings[j] })
	t.Logf("50 HTTP sessions, p95 %s", timings[47])
	for _, r := range completed[:10] {
		id, err := submit(r.user)
		if err != nil || id != r.id {
			t.Fatalf("changed receipt: %v", err)
		}
	}
	var count int64
	if err := db.Model(&store.Submission{}).Where("assignment_id = ?", work.ID).Count(&count).Error; err != nil || count != 50 {
		t.Fatalf("submissions %d: %v", count, err)
	}
	if err := db.Model(&store.ClassEvent{}).Where("classroom_id = ?", room.ID).Count(&count).Error; err != nil || count != 50 {
		t.Fatalf("outbox %d: %v", count, err)
	}
}
