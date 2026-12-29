package ielts

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSpeakingTranscription(t *testing.T) {
	clip := []byte("RIFF0000WAVEaudio")
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.FormValue("model") != "local" || r.FormValue("language") != "en" {
			t.Error("bad fields")
		}
		f, h, err := r.FormFile("file")
		if err != nil || h.Filename != "recording.wav" {
			t.Error("missing clip")
			return
		}
		defer f.Close()
		switch r.URL.Path {
		case "/redirect":
			http.Redirect(w, r, "/", 307)
		case "/empty":
			w.Write([]byte(`{"text":" "}`))
		default:
			w.Write([]byte(`{"text":" A response. "}`))
		}
	}))
	defer srv.Close()
	t.Setenv("AIELTS_TRANSCRIBE_MODEL", "local")
	t.Setenv("AIELTS_TRANSCRIBE_KEY", "")
	t.Setenv("AIELTS_TRANSCRIBE_URL", srv.URL)
	if _, err := Transcribe(context.Background(), "audio/webm", clip); !errors.Is(err, ErrInput) {
		t.Fatal(err)
	}
	for _, path := range []string{"", "/redirect", "/empty"} {
		t.Setenv("AIELTS_TRANSCRIBE_URL", srv.URL+path)
		text, err := Transcribe(context.Background(), "audio/wav", clip)
		if path == "" && (text != "A response." || err != nil) || path != "" && (text != "" || err == nil) {
			t.Fatalf("%s: %q %v", path, text, err)
		}
	}
	if calls != 3 {
		t.Fatal(calls)
	}
}
func TestSpeakingRule(t *testing.T) {
	seen := map[string]bool{}
	for _, part := range []string{"part1", "part2", "part3", "full"} {
		in := WorkflowInput{Skill: "speaking", Mode: "oral", Prompt: "Q", Answer: "A", Config: map[string]any{"part": part}}
		rule, ok := speakingRule("assess", in)
		if !ok || seen[rule] {
			t.Fatal(part)
		}
		seen[rule] = true
		in.Answer = ""
		if _, ok := speakingRule("assess", in); ok {
			t.Fatal("accepted missing answer")
		}
	}
}
