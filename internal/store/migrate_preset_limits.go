package store

import (
	"fmt"
	"log/slog"
	"math"
	"strconv"
	"strings"

	"gorm.io/gorm"
)

// repairPresetSchedulerLimits replaces maximum intervals outside 1..36500 with
// 36500, desired retentions outside (0, 1] with 0.9, and step lists the scheduler
// refuses with their defaults. Rewriting stored values is necessary because
// go-fsrs replaces every parameter with its defaults for such a maximum interval
// or a negative step, and the scheduler refuses a non-finite step; the preset is
// unusable as stored. It counts each changed row once and leaves all other
// columns, including updated_at, intact.
func repairPresetSchedulerLimits(tx *gorm.DB) error {
	if !tx.Migrator().HasTable("presets") {
		return nil
	}
	var last uint64
	var changed int64
	for {
		var presets []Preset
		if err := tx.Select("id", "maximum_interval_days", "desired_retention", "learning_steps", "relearning_steps").
			Where("id > ?", last).Order("id ASC").Limit(500).Find(&presets).Error; err != nil {
			return fmt.Errorf("repair preset limits: scan after id %d: %w", last, err)
		}
		if len(presets) == 0 {
			slog.Info("repaired preset scheduler limits", "rows_changed", changed)
			return nil
		}
		for _, p := range presets {
			last = p.ID
			updates := map[string]any{}
			if p.MaximumIntervalDays <= 0 || p.MaximumIntervalDays > DefaultMaximumIntervalDays {
				updates["maximum_interval_days"] = DefaultMaximumIntervalDays
			}
			if p.DesiredRetention <= 0 || p.DesiredRetention > 1 {
				updates["desired_retention"] = DefaultDesiredRetention
			}
			if !validStoredSteps(p.LearningSteps) {
				updates["learning_steps"] = DefaultLearningSteps
			}
			if !validStoredSteps(p.RelearningSteps) {
				updates["relearning_steps"] = DefaultRelearningSteps
			}
			if len(updates) == 0 {
				continue
			}
			result := tx.Model(&Preset{}).Where("id = ?", p.ID).UpdateColumns(updates)
			if result.Error != nil {
				return fmt.Errorf("repair preset limits: preset %d: %w", p.ID, result.Error)
			}
			changed += result.RowsAffected
		}
	}
}

func validStoredSteps(steps string) bool {
	for _, part := range strings.Split(steps, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		minutes, ok := presetStepMinutes(part)
		if !ok || minutes < 0 || math.IsNaN(minutes) || math.IsInf(minutes, 0) ||
			minutes > float64(DefaultMaximumIntervalDays*24*60) {
			return false
		}
	}
	return true
}

// presetStepMinutes parses one step the way the scheduler does: a missing unit means
// minutes, and s, m, h and d are accepted. An empty string means no steps.
func presetStepMinutes(part string) (float64, bool) {
	idx := len(part)
	for idx > 0 {
		c := part[idx-1]
		if (c >= '0' && c <= '9') || c == '.' {
			break
		}
		idx--
	}
	number, unit := part[:idx], strings.ToLower(part[idx:])
	value, err := strconv.ParseFloat(number, 64)
	if err != nil {
		return 0, false
	}
	switch unit {
	case "", "m", "min":
		return value, true
	case "s", "sec":
		return value / 60, true
	case "h", "hr":
		return value * 60, true
	case "d":
		return value * 1440, true
	default:
		return 0, false
	}
}
