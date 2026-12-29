package web

import (
	"net/http"
	"strings"
	"testing"

	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestIELTSActivatedAccount(t *testing.T) {
	ts := newSecurityServer(t, false)
	s := ts.srv
	s.ieltsAccounts = true
	s.secrets, _ = store.NewSecretCodec(testEncryptionKey())
	ctx := t.Context()
	const rows = `{"user_profiles":1,"ai_questions":1}
{"collection":"ai_questions","id":6,"owner":7,"payload":{"id":6,"user_id":7,"title":"Practice history","content_json":"{}"}}
{"collection":"user_profiles","id":7,"owner":7,"payload":{"id":7,"username":"returning","is_active":1,"is_banned":0,"at_balance":5000}}
`
	const accounts = `[{"owner":7,"learning":{"goals":{},"plans":[],"notebooks":[],"markdownNotes":[],"customDecks":[],"dailyStudySeconds":{}},"wallet":{"atBalance":5000,"transactions":[],"checkins":[],"backpack":[]}}]`
	if _, err := store.ImportLegacy(ctx, ts.db, s.secrets, strings.NewReader(rows)); err != nil {
		t.Fatal(err)
	}
	if _, err := store.ProjectAccounts(ctx, ts.db, s.secrets, strings.NewReader(accounts)); err != nil {
		t.Fatal(err)
	}
	if _, err := store.ProvisionLegacy(ctx, ts.db, s.secrets); err != nil {
		t.Fatal(err)
	}
	pair, headers := preSessionPair(t, s, "/login")
	form := map[string]string{"username": "returning", "role": "student", "password": "TestOnlyPassword!71"}
	if rec := postJSON(s, "/api/v1/auth/login", form, []*http.Cookie{pair}, headers); rec.Code != 401 {
		t.Fatal("account accessible before activation")
	}
	hash, err := auth.DefaultPasswordHasher().Hash(form["password"])
	if err != nil {
		t.Fatal(err)
	}
	if err := store.ActivateLegacy(ctx, ts.db, form["username"], hash); err != nil {
		t.Fatal(err)
	}
	rec := postJSON(s, "/api/v1/auth/login", form, []*http.Cookie{pair}, headers)
	if rec.Code != 200 {
		t.Fatalf("activated login %d", rec.Code)
	}
	history := getWithCookies(t, s, "/api/v1/practice/history", rec.Result().Cookies())
	if history.Code != 200 || !strings.Contains(history.Body.String(), "Practice history") {
		t.Fatal("missing history after login")
	}
}

func TestIELTSRegistrationPortals(t *testing.T) {
	ts := newSecurityServer(t, false)
	s := ts.srv
	s.ieltsAccounts = true
	s.invites = store.NewInviteStore(ts.db)
	t.Setenv("AIELTS_OPEN_REGISTRATION", "1")
	for path, to := range map[string]string{"/": "/login", "/reading": "/login", "/admin/users": "/login?role=admin", "/teacher-portal": "/login?role=teacher"} {
		rec := getWithCookies(t, s, path, nil)
		if rec.Code != 303 || rec.Header().Get("Location") != to {
			t.Fatalf("anonymous %s: %d %s", path, rec.Code, rec.Header().Get("Location"))
		}
	}
	for _, path := range []string{"/api/v1/profile", "/api/v1/auth/logout", "/api/v1/classes", "/api/v1/agent/ws", "/api/v1/workflows/generate"} {
		if rec := postJSON(s, path, nil, nil, nil); rec.Code != 401 {
			t.Fatalf("anonymous %s: %d", path, rec.Code)
		}
	}
	for _, portal := range []string{studentPortal, teacherPortal, store.RoleAdmin} {
		pair, headers := preSessionPair(t, s, "/register")
		submit := func(op string, form map[string]string) int {
			return postJSON(s, "/api/v1/auth/"+op, form, []*http.Cookie{pair}, headers).Code
		}
		form := map[string]string{"username": "new-" + portal, "password": "TestOnlyPassword!71", "role": portal}
		if portal != studentPortal {
			if submit("register", form) != 403 {
				t.Fatal("uninvited privileged signup")
			}
			invite := &store.Invite{Role: portal}
			if err := s.invites.Create(t.Context(), invite); err != nil {
				t.Fatal(err)
			}
			form["invite"] = invite.Token
			form["role"] = studentPortal
			if submit("register", form) != 403 {
				t.Fatal("role mismatch")
			}
			form["role"] = portal
		}
		rec := postJSON(s, "/api/v1/auth/register", form, []*http.Cookie{pair}, headers)
		if rec.Code != 200 {
			t.Fatalf("signup %s: %d %s", portal, rec.Code, rec.Body.String())
		}
		var result struct{ User struct{ Portal string } }
		decodeJSON(t, rec, &result)
		if result.User.Portal != portal {
			t.Fatalf("wrong portal %s", result.User.Portal)
		}
		if portal != studentPortal && submit("register", form) != 403 {
			t.Fatal("reused invitation")
		}
		for _, target := range []string{studentPortal, teacherPortal, store.RoleAdmin} {
			page := getWithCookies(t, s, portalHome(target), rec.Result().Cookies())
			if target == portal && page.Code != 200 {
				t.Fatalf("own portal %s: %d", portal, page.Code)
			}
			if target != portal && (page.Code != 303 || page.Header().Get("Location") != portalHome(portal)) {
				t.Fatalf("wrong portal %s -> %s: %d", portal, target, page.Code)
			}
		}
		form["role"] = "wrong"
		if submit("login", form) != 403 {
			t.Fatal("wrong login portal")
		}
		form["role"] = portal
		if submit("login", form) != 200 {
			t.Fatal("correct login failed")
		}
	}
}
