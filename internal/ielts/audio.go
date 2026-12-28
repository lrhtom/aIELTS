package ielts

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

type Narration struct {
	Text  string  `json:"text"`
	Voice string  `json:"voice"`
	Speed float64 `json:"speed"`
}

func RenderAudio(ctx context.Context, in Narration) ([]byte, error) {
	if blank(in.Text) || len(in.Text) > 12000 {
		return nil, ErrInput
	}
	if in.Voice == "" {
		in.Voice = "alloy"
	}
	switch in.Voice {
	case "alloy", "nova", "onyx":
	default:
		return nil, ErrInput
	}
	if in.Speed == 0 {
		in.Speed = 1
	}
	if in.Speed < 0.75 || in.Speed > 1.25 {
		return nil, ErrInput
	}
	endpoint := os.Getenv("AIELTS_AUDIO_URL")
	model := os.Getenv("AIELTS_AUDIO_MODEL")
	u, err := url.Parse(endpoint)
	if err != nil || u.User != nil || u.Hostname() == "" || model == "" || u.RawQuery != "" || u.Fragment != "" {
		return nil, ErrUnavailable
	}
	if u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1")) {
		return nil, ErrUnavailable
	}
	data, err := json.Marshal(map[string]any{"model": model, "input": in.Text, "voice": in.Voice, "speed": in.Speed, "response_format": "mp3"})
	if err != nil {
		return nil, ErrInput
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", endpoint, bytes.NewReader(data))
	if err != nil {
		return nil, ErrUnavailable
	}
	req.Header.Set("Content-Type", "application/json")
	if key := os.Getenv("AIELTS_AUDIO_KEY"); key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return nil, errors.New("audio request failed")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "audio/") {
		return nil, errors.New("unexpected audio response")
	}
	const limit = 16 << 20
	audio, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(audio) < 4 || len(audio) > limit || (!bytes.HasPrefix(audio, []byte("ID3")) && !(audio[0] == 0xff && audio[1]&0xe0 == 0xe0)) {
		return nil, errors.New("invalid audio stream")
	}
	return audio, nil
}
