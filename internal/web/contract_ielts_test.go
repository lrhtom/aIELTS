package web

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func TestIELTSAPIContract(t *testing.T) {
	srv, db, _, cookies, _ := newNotesServer(t)
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	srv.secrets, err = store.NewSecretCodec(base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile("../../tools/aielts/openapi.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Paths      map[string]map[string]json.RawMessage `json:"paths"`
		Components struct {
			Schemas map[string]struct {
				Required []string `json:"required"`
			} `json:"schemas"`
		} `json:"components"`
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		t.Fatal(err)
	}
	registered := map[string]bool{}
	for _, route := range srv.router.Routes() {
		path := strings.ReplaceAll(strings.TrimPrefix(route.Path, "/api/v1"), ":id", "{id}")
		path = strings.ReplaceAll(path, ":file", "{file}")
		path = strings.ReplaceAll(path, ":key", "{key}")
		if path == "/workflows/:operation" {
			for _, op := range []string{"generate", "assess", "audio", "transcribe"} {
				registered["post /workflows/"+op] = true
			}
			continue
		}
		registered[strings.ToLower(route.Method)+" "+path] = true
	}
	for path, methods := range doc.Paths {
		for method := range methods {
			if !registered[method+" "+path] {
				t.Errorf("unregistered route %s %s", method, path)
			}
		}
	}
	for path, schema := range map[string]string{"/study": "", "/classes": "Classes", "/feedback": "Feedback", "/prompts": "Prompts", "/models": "Models", "/practice/history": "", "/writing/history": ""} {
		if _, ok := doc.Paths[path]["get"]; !ok {
			t.Errorf("undocumented route %s", path)
		}
		endpoint := "/api/v1" + path
		if r := getWithCookies(t, srv, endpoint, nil); r.Code != 401 {
			t.Errorf("%s anonymous status %d", path, r.Code)
		}
		response := getWithCookies(t, srv, endpoint, cookies)
		var payload map[string]json.RawMessage
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &payload) != nil {
			t.Errorf("%s status %d", path, response.Code)
			continue
		}
		fields := doc.Components.Schemas[schema].Required
		if path == "/study" {
			fields = []string{"revision", "account", "wallet", "data"}
		} else if schema == "" {
			fields = []string{"records"}
		}
		if len(fields) == 0 {
			t.Errorf("%s missing schema", path)
		}
		for _, key := range fields {
			if _, ok := payload[key]; !ok {
				t.Errorf("%s response missing %s", path, key)
			}
		}
	}
}
