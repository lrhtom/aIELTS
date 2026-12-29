package web

import (
	"context"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"net/http"
	"strings"
	"testing"
)

func TestPlatformInspection(t *testing.T) {
	srv, db, _, admin, _ := newNotesServer(t)
	srv.secrets = mustCodec(t)
	id, user, _ := createUserAndLogin(t, srv, db, "learner")
	target := userPublicID(t, db, id)
	t.Setenv("AIELTS_MODEL_URL", "")
	for _, kind := range []string{"insights", "routes", "health", "address"} {
		path := "/api/v1/platform?inspect=" + kind + "&user=" + target
		for _, c := range []struct {
			cookies []*http.Cookie
			status  int
		}{{admin, 200}, {user, 403}, {nil, 401}} {
			response := jsonRequest(t, srv, "GET", path, "", c.cookies, "")
			if response.Code != c.status {
				t.Fatalf("%s got %d expected %d: %.160s", kind, response.Code, c.status, response.Body.String())
			}
			if kind == "routes" && c.status == 200 && !strings.Contains(response.Body.String(), "/api/v1/platform") {
				t.Fatal("missing registered API")
			}
		}
	}
	if r := jsonRequest(t, srv, "POST", "/api/v1/platform", `{"action":"probe","key":"confirm-probe"}`, admin, ""); r.Code != 403 {
		t.Fatal("missing CSRF", r.Code)
	}
	if modelFailureCode(context.Canceled) != "cancelled" || modelFailureCode(ielts.ProviderStatus(429)) != "http_429" {
		t.Fatal("failure classification")
	}
}
