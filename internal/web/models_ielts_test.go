package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestIELTSOfficialModels(t *testing.T) {
	const flash, pro = "deepseek-flash", "deepseek-v4-pro"
	const secret = "placeholder-secret"
	const custom = "https://example.org/v1/chat/completions"
	received := make(chan string, 2)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Model string }
		if r.URL.Path != "/chat/completions" || r.Header.Get("Authorization") != "Bearer "+secret || json.NewDecoder(r.Body).Decode(&body) != nil {
			w.WriteHeader(400)
			return
		}
		received <- body.Model
		fmt.Fprint(w, `{"choices":[{"message":{"content":"{\"feedback\":\"OK\"}"}}]}`)
	}))
	defer provider.Close()
	t.Setenv("AIELTS_MODEL_NAME", flash)
	t.Setenv("AIELTS_MODEL_URL", provider.URL+"/chat/completions")
	t.Setenv("AIELTS_MODEL_KEY", secret)
	t.Setenv("AIELTS_MODEL_ENDPOINTS", custom)
	t.Setenv("AIELTS_MODEL_ALTERNATIVES", "")
	ts := newSecurityServer(t, false)
	s := ts.srv
	s.secrets, _ = store.NewSecretCodec(testEncryptionKey())
	const endpoint = "/api/v1/models"
	post := func(cmd modelEdit, want int) {
		t.Helper()
		rec := postJSONWithSession(s, endpoint, cmd, ts.cookies, ts.csrf)
		if rec.Code != want || strings.Contains(rec.Body.String(), secret) {
			t.Fatalf("action %s returned %d or leaked key", cmd.Action, rec.Code)
		}
	}
	// Save a custom selection before upgrading the server from one to two official routes.
	post(modelEdit{Action: "add", Name: "Example", BaseURL: custom, Model: "demo", APIKey: "custom-" + secret}, 200)
	first, _, err := s.readModels(t.Context(), ts.ownerID)
	if err != nil || len(first.Routes) != 2 {
		t.Fatal("initial settings")
	}
	personal := first.Routes[1].ID
	post(modelEdit{Action: "select", ID: personal}, 200)
	t.Setenv("AIELTS_MODEL_ALTERNATIVES", " "+pro+", "+flash+", "+pro)
	rec := getWithCookies(t, s, endpoint, ts.cookies)
	if rec.Code != 200 || strings.Contains(rec.Body.String(), secret) || strings.Contains(rec.Body.String(), provider.URL) {
		t.Fatal("invalid response or leaked settings")
	}
	var result struct {
		Models              []routeInfo
		SelectedModelID     string
		TutorContextLimit   int
		MaxGenerationTokens int
	}
	decodeJSON(t, rec, &result)
	if result.TutorContextLimit != 256_000 || result.MaxGenerationTokens != 100_000 {
		t.Fatal("incorrect tutor history limit")
	}
	if len(result.Models) != 3 || result.SelectedModelID != personal || result.Models[2].ID != personal {
		t.Fatal("lost existing settings")
	}
	for i, name := range []string{flash, pro} {
		route := result.Models[i]
		if route.Model != name || route.Provider != "deepseek" || !route.Enabled || !route.Configured {
			t.Fatal("incorrect official model")
		}
		post(modelEdit{Action: "edit", ID: route.ID, Name: "edited", BaseURL: custom, Model: "demo", APIKey: "custom-" + secret}, 400)
		post(modelEdit{Action: "delete", ID: route.ID}, 400)
		post(modelEdit{Action: "select", ID: route.ID}, 200)
		set, value, err := s.readModels(t.Context(), ts.ownerID)
		if err != nil || set.Selected != route.ID || strings.Contains(string(value.Data), `"`+secret+`"`) {
			t.Fatal("selection or credential isolation failed")
		}
		model := set.resolve(set.Selected)
		out, err := model.Run(t.Context(), "assess", ielts.WorkflowInput{Skill: "reading", Prompt: "Example", Answer: "Answer"})
		if err != nil || out.Feedback != "OK" || len(received) != 1 || <-received != name {
			t.Fatalf("wrong workflow model %s: %v", name, err)
		}
	}
	if ielts.ConfiguredModel().Name != flash {
		t.Fatal("per-account selection changed the server default")
	}
	t.Setenv("AIELTS_MODEL_ALTERNATIVES", "")
	set, _, err := s.readModels(t.Context(), ts.ownerID)
	if err != nil || set.resolve(set.Selected).Endpoint != "" || len(set.Routes) != 2 {
		t.Fatal("removed model must not redirect requests")
	}
}
