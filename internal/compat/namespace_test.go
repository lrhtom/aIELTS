package compat

import "testing"

func TestPrevious(t *testing.T) {
	for _, name := range []string{"", "aielts", "../legacy", "x; path=/", "old.name", "other user"} {
		t.Setenv("AIELTS_PREVIOUS_NAMESPACE", name)
		if got := Previous("_session"); got != "" {
			t.Fatalf("invalid namespace accepted: %q", got)
		}
	}
	t.Setenv("AIELTS_PREVIOUS_NAMESPACE", "legacy")
	if Previous(".db") != "legacy.db" {
		t.Fatal("expected explicitly configured database name")
	}
}
