package web

import (
	"slices"
	"testing"
	"time"
)

func TestStudyRejectedFields(t *testing.T) {
	initial := []byte(`{"plans":[{"id":"p","lockedDay":"2026-12-29","dailyCount":5}]}`)
	now := time.Date(2026, 12, 29, 8, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name     string
		proposed string
		want     []string
	}{
		{"locked plan", `{"plans":[{"id":"p","dailyCount":7}],"tasks":[{"text":"keep"}]}`, []string{"plans"}},
		{"two collections", `{"notebooks":[{"id":"n","entries":[{"word":"write"},{"word":"Write"}]}],"exams":[{"id":"x","parts":[{"skill":"writing","state":"submitted"}]}]}`, []string{"notebooks", "exams"}},
		{"unrelated", `{"tasks":[]}`, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := rejectedStudyFields(initial, []byte(tc.proposed), false, now); !slices.Equal(got, tc.want) {
				t.Fatalf("rejected %v, want %v", got, tc.want)
			}
		})
	}
}
