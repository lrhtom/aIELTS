package web

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/lrhtom/aIELTS_backend/internal/api"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

type routeInfo struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Provider   string `json:"provider"`
	BaseURL    string `json:"baseUrl"`
	Model      string `json:"model"`
	Enabled    bool   `json:"enabled"`
	Configured bool   `json:"keyConfiguredOnServer"`
	Tested     *int64 `json:"lastTestedAt"`
	Status     string `json:"lastStatus"`
}
type modelSettings struct {
	Routes   []routeInfo
	Keys     map[string]string
	Selected string
	Retries  int
}
type modelEdit struct {
	Action, ID, BaseURL, Name, Model, APIKey string
	RetryLimit                               int
}

func allowedEndpoints() []string {
	list := []string{}
	for _, entry := range strings.Split(os.Getenv("AIELTS_MODEL_ENDPOINTS"), ",") {
		raw := strings.TrimSpace(entry)
		u, err := url.Parse(raw)
		if err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && u.RawQuery == "" && u.Fragment == "" {
			list = append(list, raw)
		}
	}
	return list
}

// Keep the original default ID for existing accounts. Additional models are
// keyed by name so that changing their order cannot change a user's choice.
func officialRoutes() []routeInfo {
	base := ielts.ConfiguredModel()
	names := []string{base.Name}
	for _, raw := range strings.Split(os.Getenv("AIELTS_MODEL_ALTERNATIVES"), ",") {
		name := strings.TrimSpace(raw)
		if name != "" && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	routes := make([]routeInfo, 0, len(names))
	for i, name := range names {
		id := "official"
		if i > 0 {
			id += ":" + name
		}
		provider, label := "openai", name
		if strings.HasPrefix(name, "deepseek-") {
			provider = "deepseek"
		}
		switch name {
		case "deepseek-flash":
			label = "DeepSeek Flash"
		case "deepseek-v4-pro":
			label = "DeepSeek V4 Pro"
		case "":
			label = "aIELTS"
		}
		routes = append(routes, routeInfo{
			ID: id, Name: label, Provider: provider, Model: name,
			Enabled: name != "" && base.Endpoint != "", Configured: base.Key != "", Status: "untested",
		})
	}
	return routes
}

func (s *Server) readModels(ctx context.Context, uid uint64) (modelSettings, store.StudyValue, error) {
	value, err := store.LoadStudy(ctx, s.db, s.secrets, uid, "models")
	set := modelSettings{Keys: map[string]string{}, Selected: "official", Retries: 1}
	if err != nil {
		return set, value, err
	}
	if value.Revision > 0 {
		if err := json.Unmarshal(value.Data, &set); err != nil {
			return set, value, err
		}
	}
	// Rebuild official entries from server configuration on every read. Retain
	// only matching test results and the caller's existing custom routes.
	saved := set.Routes
	set.Routes = officialRoutes()
	allowed := allowedEndpoints()
	for _, old := range saved {
		if old.Provider == "custom" {
			old.Enabled = slices.Contains(allowed, old.BaseURL)
			old.Configured = set.Keys[old.ID] != ""
			set.Routes = append(set.Routes, old)
			continue
		}
		for i := range set.Routes {
			current := &set.Routes[i]
			if current.ID == old.ID && current.Model == old.Model {
				current.Tested = old.Tested
				current.Status = old.Status
				break
			}
		}
	}
	return set, value, nil
}

func (set modelSettings) resolve(id string) ielts.Model {
	for _, route := range officialRoutes() {
		if route.ID == id && route.Enabled {
			model := ielts.ConfiguredModel()
			model.Name = route.Model
			return model
		}
	}
	for _, r := range set.Routes {
		if r.Provider == "custom" && r.ID == id && r.Enabled && set.Keys[id] != "" && slices.Contains(allowedEndpoints(), r.BaseURL) {
			return ielts.Model{Endpoint: r.BaseURL, Name: r.Model, Key: set.Keys[id]}
		}
	}
	// Never silently forward data to a provider other than the one selected.
	return ielts.Model{}
}

func (set *modelSettings) change(ctx context.Context, cmd modelEdit) (string, error) {
	bad := store.ErrPlatformInput
	index := slices.IndexFunc(set.Routes, func(r routeInfo) bool { return r.ID == cmd.ID })
	if len(cmd.APIKey) > 4096 || strings.ContainsAny(cmd.APIKey, "\r\n") || len(cmd.Model) > 200 || len(cmd.Name) > 200 {
		return "", bad
	}
	switch cmd.Action {
	case "add", "edit":
		if !slices.Contains(allowedEndpoints(), cmd.BaseURL) || strings.TrimSpace(cmd.Name) == "" || strings.TrimSpace(cmd.Model) == "" {
			return "", bad
		}
		if cmd.Action == "add" {
			customCount := 0
			for _, route := range set.Routes {
				if route.Provider == "custom" {
					customCount++
				}
			}
			if customCount >= 10 || cmd.APIKey == "" {
				return "", bad
			}
			cmd.ID = uuid.NewString()
			index = len(set.Routes)
			set.Routes = append(set.Routes, routeInfo{})
		} else if index < 0 || set.Routes[index].Provider != "custom" || set.Routes[index].BaseURL != cmd.BaseURL && cmd.APIKey == "" {
			return "", bad
		}
		if cmd.APIKey != "" {
			set.Keys[cmd.ID] = cmd.APIKey
		}
		set.Routes[index] = routeInfo{ID: cmd.ID, Model: cmd.Model, Name: cmd.Name, Provider: "custom", BaseURL: cmd.BaseURL, Enabled: true, Configured: true, Status: "untested"}
	case "delete":
		if index < 0 || set.Routes[index].Provider != "custom" {
			return "", bad
		}
		delete(set.Keys, cmd.ID)
		set.Routes = slices.Delete(set.Routes, index, index+1)
		if set.Selected == cmd.ID {
			set.Selected = "official"
		}
	case "select":
		if index < 0 || !set.Routes[index].Enabled {
			return "", bad
		}
		set.Selected = cmd.ID
	case "retry":
		if cmd.RetryLimit < 0 || cmd.RetryLimit > 2 {
			return "", bad
		}
		set.Retries = cmd.RetryLimit
	case "test":
		model := set.resolve(cmd.ID)
		if cmd.ID == "" {
			if !slices.Contains(allowedEndpoints(), cmd.BaseURL) || cmd.Model == "" || cmd.APIKey == "" {
				return "", bad
			}
			model = ielts.Model{Endpoint: cmd.BaseURL, Name: cmd.Model, Key: cmd.APIKey}
		} else if index < 0 {
			return "", bad
		}
		_, err := model.Complete(ctx, []ielts.Message{{Role: "user", Content: "Reply OK."}}, false)
		status := "ok"
		if err != nil {
			status = "error"
		}
		if index >= 0 {
			now := time.Now().UnixMilli()
			set.Routes[index].Tested = &now
			set.Routes[index].Status = status
		}
		return status, nil
	default:
		return "", bad
	}
	return "", nil
}

func (s *Server) models(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	u, ok := s.profileSessionOnly(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	set, value, err := s.readModels(ctx, u.ID)
	if err != nil {
		studyError(c, 500, api.CodeInternal)
		return
	}
	testStatus := ""
	if c.Request.Method == http.MethodPost {
		var cmd modelEdit
		if c.ShouldBindJSON(&cmd) != nil {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		if cmd.Action == "test" && !s.modelBudget(c, u.ID) {
			return
		}
		testStatus, err = set.change(ctx, cmd)
		if err != nil {
			studyError(c, 400, api.CodeInvalidRequest)
			return
		}
		if cmd.Action != "test" || cmd.ID != "" {
			value.Data, err = json.Marshal(set)
			if err == nil {
				err = store.SaveStudy(ctx, s.db, s.secrets, value)
				if err == nil {
					value.Revision++
				}
			}
			if errors.Is(err, store.ErrVersionConflict) {
				studyError(c, 409, api.CodeConflict)
				return
			}
			if err != nil {
				studyError(c, 500, api.CodeInternal)
				return
			}
		}
	}
	c.JSON(200, gin.H{"modelRevision": value.Revision, "models": set.Routes, "selectedModelId": set.Selected, "aiRetryLimit": set.Retries, "allowedEndpoints": allowedEndpoints(), "testStatus": testStatus, "tutorContextLimit": ielts.TutorContextLimit, "maxGenerationTokens": ielts.MaxGenerationTokens})
}
