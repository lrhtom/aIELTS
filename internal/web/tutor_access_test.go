package web

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestIELTSTutorAccountGuard(t *testing.T) {
	ts := newSecurityServer(t, false)
	s := ts.srv
	s.secrets, _ = store.NewSecretCodec(testEncryptionKey())
	ctx := t.Context()
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	if _, _, ok := s.bindTutor(c); ok {
		t.Fatal("anonymous tool binding")
	}
	var sess store.Session
	if err := s.db.Where("user_id = ?", ts.ownerID).First(&sess).Error; err != nil {
		t.Fatal(err)
	}
	user, err := store.NewUserStore(s.db).ByID(ctx, ts.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	c.Set("auth.user", user)
	c.Set("auth.session", &sess)
	tools, active, ok := s.bindTutor(c)
	if !ok || !active(ctx) {
		t.Fatal("session rejected")
	}
	w := store.Wallet{Balance: 789}
	for range 24 {
		w.Transactions = append(w.Transactions, store.Movement{ID: "hidden", Currency: "AT_COIN", Key: "hidden", Source: "hidden", Reason: "hidden", Delta: 111})
	}
	data, _ := json.Marshal(w)
	doc := store.StudyValue{UserID: user.ID, Name: "wallet", Data: data}
	if err := store.SaveStudy(ctx, s.db, s.secrets, doc); err != nil {
		t.Fatal(err)
	}
	result, err := tools.run(ctx, ielts.TutorBalance)
	if err != nil || result.Balance == nil || *result.Balance != 789 || len(result.Transactions) != 0 {
		t.Fatal("incorrect balance projection")
	}
	result, err = tools.run(ctx, ielts.TutorTransactions)
	raw, _ := json.Marshal(result)
	if err != nil || result.Balance != nil || len(result.Transactions) != 20 || strings.Contains(string(raw), "hidden") {
		t.Fatal("unsafe transaction projection")
	}
	if _, err := tools.run(ctx, "store"); err == nil {
		t.Fatal("write tool accepted")
	}
	after, err := store.LoadStudy(ctx, s.db, s.secrets, user.ID, "wallet")
	if err != nil || after.Revision != 1 {
		t.Fatal("read mutated wallet")
	}
	fake := *user
	fake.ID++
	c.Set("auth.user", &fake)
	if _, _, ok := s.bindTutor(c); ok {
		t.Fatal("principal mismatch accepted")
	}
	c.Set("auth.user", user)
	t.Setenv("AIELTS_TUTOR_DAILY_TOKENS", "102000")
	request := uuid.NewString()
	settle, err := s.reserveTutor(ctx, c, request, 1000)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.reserveTutor(ctx, c, request, 1000); err == nil {
		t.Fatal("duplicate request authorized")
	}
	if _, err := s.reserveTutor(ctx, c, uuid.NewString(), 1000); err == nil {
		t.Fatal("over budget")
	}
	settle(700)
	if _, err := s.reserveTutor(ctx, c, uuid.NewString(), 1000); err != nil {
		t.Fatal(err)
	}
	if err := store.NewSessionStore(s.db).Revoke(ctx, sess.ID, time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := tools.run(ctx, ielts.TutorBalance); err == nil || active(ctx) {
		t.Fatal("revoked session read wallet")
	}
}
