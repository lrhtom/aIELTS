package store

import (
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"net/netip"
	"time"
)

type AddressReview struct {
	IP      string `json:"ip"`
	LoginAt int64  `json:"loginAt"`
}

// A session stores the address at login, never the user's last request address.
func PlatformAddress(ctx context.Context, db *gorm.DB, actor *User, target string) (AddressReview, error) {
	var result AddressReview
	if actor == nil || actor.Status != StatusActive || actor.Role != RoleAdmin || actor.PublicID == target {
		return result, ErrClassDenied
	}
	var session Session
	q := db.WithContext(ctx)
	err := q.Select("ip", "created_at").Where("user_id IN (?) AND revoked_at IS NULL AND expires_at > ?", q.Model(&User{}).Select("id").Where("public_id = ?", target), time.Now().UTC()).Order("created_at DESC, id DESC").Take(&session).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return result, nil
	}
	if err != nil || session.IP == nil {
		return result, err
	}
	ip, err := netip.ParseAddr(*session.IP)
	if err != nil || !ip.Unmap().IsGlobalUnicast() || ip.Zone() != "" {
		return result, nil
	}
	return AddressReview{ip.Unmap().String(), session.CreatedAt.UnixMilli()}, nil
}

type PlatformInsight struct {
	Calls, Tokens, Failures int64
	Usage                   []ModelUsage
	Completed               map[string]int
}

func PlatformInsights(ctx context.Context, db *gorm.DB, codec *SecretCodec, actor *User, target string, from, to time.Time, offset int) (PlatformInsight, error) {
	var out PlatformInsight
	if actor == nil || actor.Status != StatusActive || actor.Role != RoleAdmin {
		return out, ErrClassDenied
	}
	if offset < 0 || offset > 1000000 || (!to.IsZero() && !to.After(from)) {
		return out, ErrPlatformInput
	}
	q := db.WithContext(ctx)
	var user User
	if err := q.Select("id").Where("public_id = ?", target).Take(&user).Error; err != nil {
		return out, err
	}
	usage := q.Model(&ModelUsage{}).Where("user_id = ?", user.ID)
	if !from.IsZero() {
		usage = usage.Where("created_at >= ?", from)
	}
	if !to.IsZero() {
		usage = usage.Where("created_at < ?", to)
	}
	var totals struct{ Calls, Tokens, Failures int64 }
	if err := usage.Session(&gorm.Session{}).Select("COUNT(*) AS calls, COALESCE(SUM(tokens),0) AS tokens, COALESCE(SUM(CASE WHEN success THEN 0 ELSE 1 END),0) AS failures").Scan(&totals).Error; err != nil {
		return out, err
	}
	out.Calls, out.Tokens, out.Failures = totals.Calls, totals.Tokens, totals.Failures
	// Never return free-form model names, user inputs or provider errors.
	if err := usage.Select("request_id", "created_at", "operation", "tokens", "elapsed_ms", "success", "failure").Order("created_at DESC, request_id DESC").Offset(offset).Limit(50).Find(&out.Usage).Error; err != nil {
		return out, err
	}
	value, err := LoadStudy(ctx, q, codec, user.ID, "learning")
	if err != nil {
		return out, err
	}
	out.Completed = studyCounts(value.Data)
	return out, nil
}

func studyCounts(data []byte) map[string]int {
	type attempt struct {
		ID, Feedback string
		SubmittedAt  int64
	}
	type section struct {
		ID, PaperID string
		Number      int
		Submitted   bool
	}
	var study struct {
		Practice map[string]attempt
		Archive  []struct {
			Skill   string
			Attempt attempt
		}
		ReadingPassages, ListeningSections []section
		WritingDrafts, SpeakingSessions    []attempt
		Plans                              []struct {
			Words []struct{ FSRS struct{ Reps int } }
		}
		Exams []struct {
			ID    string
			Parts []struct{ State string }
		}
	}
	if len(data) > 0 && json.Unmarshal(data, &study) != nil {
		return nil
	}
	out := map[string]int{"listening": 0, "reading": 0, "writing": 0, "speaking": 0, "mock": 0, "vocab": 0}
	seen := map[string]bool{}
	add := func(skill, id string, done bool) {
		if _, ok := out[skill]; !ok || !done || id == "" || seen[skill+":"+id] {
			return
		}
		seen[skill+":"+id] = true
		out[skill]++
	}
	for skill, a := range study.Practice {
		add(skill, a.ID, a.Feedback != "")
	}
	for _, a := range study.Archive {
		add(a.Skill, a.Attempt.ID, a.Attempt.Feedback != "")
	}
	for skill, items := range map[string][]attempt{"speaking": study.SpeakingSessions, "writing": study.WritingDrafts} {
		for _, a := range items {
			add(skill, a.ID, a.SubmittedAt > 0 || a.Feedback != "")
		}
	}
	for skill, items := range map[string][]section{"listening": study.ListeningSections, "reading": study.ReadingPassages} {
		incomplete := map[string]bool{}
		for _, part := range items {
			id := part.PaperID
			if id == "" {
				id = part.ID
			}
			if id == "" && part.Number >= 1 && part.Number <= 4 {
				id = string(rune('0' + part.Number))
			}
			incomplete[id] = incomplete[id] || !part.Submitted
		}
		for id, missing := range incomplete {
			add(skill, id, !missing)
		}
	}
	for _, exam := range study.Exams {
		done := len(exam.Parts) > 0
		for _, part := range exam.Parts {
			if part.State == "running" || part.State == "ready" {
				done = false
			}
		}
		add("mock", exam.ID, done)
	}
	for _, plan := range study.Plans {
		for _, word := range plan.Words {
			if word.FSRS.Reps > 0 {
				out["vocab"]++
			}
		}
	}
	return out
}
