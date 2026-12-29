package web

import (
	"net/http"
	"strings"
	"testing"
)

func TestRetiredRoutesUnregistered(t *testing.T) {
	srv, _, _, _, _ := newNotesServer(t)
	study := false
	for _, route := range srv.router.Routes() {
		if route.Path == "/api/v1/study" {
			study = true
		}
		for _, path := range []string{"/decks", "/review", "/import", "/api/v1/decks", "/api/v1/review", "/api/v1/keys", "/mcp", "/card-frame", "/edit-frame", "/settings/keys", "/presets"} {
			if route.Path == path || strings.HasPrefix(route.Path, path+"/") {
				t.Errorf("retired route still registered: %s", route.Path)
			}
		}
	}
	if !study {
		t.Fatal("missing learning API")
	}
}

// TestSettingsEmailChangeRouteReachable asserts the change-email entry page /settings/email is still a real page reachable
// by signed-in users (returns the app shell), and anonymous access is still redirected to the login page first. Whether the card is shown inside the page is the frontend's decision.
func TestSettingsEmailChangeRouteReachable(t *testing.T) {
	ts := newSecurityServer(t, false)

	page := getWithCookies(t, ts.srv, "/settings/email", ts.cookies)
	if page.Code != http.StatusOK {
		t.Fatalf("GET /settings/email status = %d, want 200 (body %s)", page.Code, snippet(page.Body.String()))
	}
	if !strings.Contains(page.Body.String(), `id="app"`) {
		t.Errorf("GET /settings/email did not serve the SPA shell: %s", snippet(page.Body.String()))
	}

	anon := getWithCookies(t, ts.srv, "/settings/email", nil)
	if anon.Code != http.StatusSeeOther {
		t.Fatalf("anonymous GET /settings/email status = %d, want 303", anon.Code)
	}
	if loc := anon.Header().Get("Location"); loc != "/login" {
		t.Errorf("anonymous GET /settings/email Location = %q, want /login", loc)
	}
}
