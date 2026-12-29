package web

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestWritingHistorySessionAndOwnership(t *testing.T) {
	srv, db, uid, cookies, _ := newNotesServer(t)
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	codec, err := store.NewSecretCodec(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	srv.secrets = codec
	ctx := t.Context()
	const input = `{"user_profiles":2,"writing_service_records":2}
{"collection":"user_profiles","id":1,"owner":1,"payload":{"id":1}}
{"collection":"user_profiles","id":2,"owner":2,"payload":{"id":2}}
{"collection":"writing_service_records","id":1,"owner":1,"payload":{"id":1,"user_id":1,"title":"Hidden","service_type":"task1_teacher","content":"{}"}}
{"collection":"writing_service_records","id":2,"owner":2,"payload":{"id":2,"user_id":2,"title":"Visible","service_type":"correction","content":"{\"task_type\":\"task2\",\"text\":\"Sample essay\",\"private\":\"Sensitive\"}"}}
`
	if _, err := store.ImportLegacy(ctx, db, codec, strings.NewReader(input)); err != nil {
		t.Fatal(err)
	}
	const path = "/api/v1/writing/history"
	if rec := getWithCookies(t, srv, path, nil); rec.Code != 401 {
		t.Fatalf("anonymous: %d", rec.Code)
	}
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Header.Set("Authorization", "Bearer example")
	for _, cookie := range cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != 403 {
		t.Fatalf("bearer: %d", rec.Code)
	}
	if rec := getWithCookies(t, srv, path, cookies); rec.Code != 200 || rec.Body.String() != `{"records":[]}` {
		t.Fatalf("unbound: %d %s", rec.Code, rec.Body.String())
	}
	u, err := store.NewUserStore(db).ByID(ctx, uid)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.BindLegacy(ctx, db, codec, 2, u.PublicID); err != nil {
		t.Fatal(err)
	}
	if err := store.BindLegacy(ctx, db, codec, 1, u.PublicID); err == nil {
		t.Fatal("accepted second owner")
	}
	for _, tc := range []struct {
		suffix   string
		status   int
		contains string
	}{
		{"", 200, "Visible"}, {"/2", 200, "Sample essay"}, {"/1", 404, "not_found"}, {"/0", 400, "invalid_request"},
	} {
		rec := getWithCookies(t, srv, path+tc.suffix, cookies)
		text := rec.Body.String()
		if rec.Code != tc.status || !strings.Contains(text, tc.contains) || strings.Contains(text, "Hidden") || strings.Contains(text, "user_id") || strings.Contains(text, "Sensitive") ||
			(tc.suffix == "" && strings.Contains(text, "Sample essay")) || !strings.Contains(rec.Header().Get("Cache-Control"), "no-store") {
			t.Fatalf("%s: %d %s", tc.suffix, rec.Code, text)
		}
	}
}
