package web

import (
	"context"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/mail"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

type codeMailbox struct{ messages chan mail.Message }

func (m codeMailbox) Send(_ context.Context, _ mail.SMTPConfig, msg mail.Message) error {
	m.messages <- msg
	return nil
}

func (m codeMailbox) Test(context.Context, mail.SMTPConfig) error { return nil }

func TestIELTSRegistration(t *testing.T) {
	ts := newSecurityServer(t, false)
	t.Setenv("AIELTS_OPEN_REGISTRATION", "1")
	s := ts.srv
	s.ieltsAccounts = true
	s.secrets, _ = store.NewSecretCodec(testEncryptionKey())
	pair, headers := preSessionPair(t, s, "/register")
	post := func(path string, input map[string]string) *httptest.ResponseRecorder {
		return postJSON(s, "/api/v1/auth/"+path, input, []*http.Cookie{pair}, headers)
	}
	form := map[string]string{"username": "practice", "password": "TestOnlyPassword!71"}
	reg := post("register", form)
	if reg.Code != 200 || strings.Contains(reg.Body.String(), store.NoMailboxSuffix) {
		t.Fatalf("username signup %d", reg.Code)
	}
	var session struct {
		Authenticated bool
		CSRF          string `json:"csrf_token"`
	}
	decodeJSON(t, reg, &session)
	if !session.Authenticated || session.CSRF == "" {
		t.Fatal("no registration session")
	}
	if getWithCookies(t, s, "/api/v1/profile", reg.Result().Cookies()).Code != 200 {
		t.Fatal("registration did not log in")
	}
	if postJSONWithSession(s, "/api/v1/auth/logout", nil, reg.Result().Cookies(), session.CSRF).Code != 200 {
		t.Fatal("logout failed")
	}
	if getWithCookies(t, s, "/api/v1/profile", reg.Result().Cookies()).Code != 401 {
		t.Fatal("logged out account still active")
	}
	form["username"] = "practice2"
	form["email"] = "STUDENT@example.org"
	if rec := post("send-code", form); rec.Code != 503 {
		t.Fatalf("mail not configured: %d", rec.Code)
	}
	if rec := postJSON(s, "/api/v1/auth/send-code", form, nil, nil); rec.Code != 403 {
		t.Fatalf("CSRF: %d", rec.Code)
	}
	mailbox := codeMailbox{make(chan mail.Message, 8)}
	ob := mail.NewOutbox(mail.Deps{DB: ts.db, Secrets: s.secrets, Sender: mailbox, Logger: discardLogger()})
	s.setMailOutbox(ob, "")
	ob.Start(t.Context())
	defer ob.Stop()
	if rec := post("send-code", form); rec.Code != 200 {
		t.Fatalf("send: %d %s", rec.Code, rec.Body.String())
	}
	var code string
	select {
	case msg := <-mailbox.messages:
		code = regexp.MustCompile("[0-9]{6}").FindString(msg.TextBody)
		if code == "" || msg.To != "student@example.org" {
			t.Fatal("missing localized code")
		}
	case <-time.After(6 * time.Second):
		t.Fatal("no verification mail")
	}
	if rec := post("send-code", form); rec.Code != 429 {
		t.Fatalf("cooldown: %d", rec.Code)
	}
	form["verification_code"] = code
	form["username"] = "different"
	if rec := post("register", form); rec.Code != 400 {
		t.Fatal("code not bound to username")
	}
	form["username"] = "practice2"
	if rec := post("register", form); rec.Code != 200 {
		t.Fatalf("verified signup: %d", rec.Code)
	}
	u, err := s.users.ByUsername(t.Context(), form["username"])
	if err != nil || u.EmailVerifiedAt == nil || u.Role != store.RoleUser {
		t.Fatal("unverified or privileged account")
	}
	if rec := post("register", form); rec.Code != 400 {
		t.Fatal("code replay")
	}
	ob.Stop()
	if rec := post("forgot-password", map[string]string{"email": u.Username}); rec.Code != 200 {
		t.Fatal("username recovery")
	}
	rows := outboxByType(t, ts.db, mail.TypePasswordReset)
	if len(rows) != 1 || rows[0].To != u.Email {
		t.Fatal("missing recovery link")
	}
	token := tokenFromBody(t, rows[0].TextBody)
	if rec := resetPasswordJSON(t, ts, token, "NewTestOnlyPassword!52"); rec.Code != 200 {
		t.Fatalf("reset %d", rec.Code)
	}
	if rec := resetPasswordJSON(t, ts, token, "AgainTestPassword!53"); rec.Code == 200 {
		t.Fatal("reused reset token")
	}
	if err := store.PutSetting(t.Context(), ts.db, auth.SettingKeyRegistrationPolicy, "closed", nil, time.Now()); err != nil {
		t.Fatal(err)
	}
	if rec := post("register", map[string]string{"username": "closed", "password": "TestOnlyPassword!12"}); rec.Code != 403 {
		t.Fatalf("closed site %d", rec.Code)
	}
}
