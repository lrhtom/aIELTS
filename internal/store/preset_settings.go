package store

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
)

const (
	// DefaultOptimizeMinReviews is the default optimization threshold (by default fewer than 500 reviews is rejected).
	// Administrators can adjust it through SettingKeyOptimizeMinReviews in the settings table.
	DefaultOptimizeMinReviews = 500

	// SettingKeyOptimizeMinReviews is the settings key for the threshold override. Per the settings table convention the value is stored as JSON-encoded
	// text (see PutSetting / LoadSettings) and holds a decimal integer review count.
	SettingKeyOptimizeMinReviews = "optimize.min_reviews"

	// MinOptimizeMinReviews is the floor of the optimization threshold.
	// Rationale: in a measurement over 250 cards / 1969 real log entries, with fewer than roughly 184 usable items the adapter cannot learn or falls back to
	// the default weights, the metrics before and after optimization are identical, and the page reports "not improved" for an optimization that never had a chance. 184 items
	// is about 210 reviews, so 300 leaves headroom. A threshold below the floor blocks no optimization that would yield a misleading conclusion.
	MinOptimizeMinReviews = 300
)

// OptimizeMinReviews reads the current optimization threshold. When unset, empty or invalid it falls back to the default:
// a typo by an administrator (writing "many", say) must never make the optimize entry point permanently unusable; falling back to the default is explicable behaviour.
func OptimizeMinReviews(ctx context.Context, db *gorm.DB) (int, error) {
	settings, err := LoadSettings(ctx, db)
	if err != nil {
		return 0, err
	}
	raw := strings.TrimSpace(settings[SettingKeyOptimizeMinReviews])
	if raw == "" {
		return DefaultOptimizeMinReviews, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 {
		// A non-positive threshold is meaningless (>=1 is needed to block anything); fall back to the default and let the caller proceed as usual.
		return DefaultOptimizeMinReviews, nil
	}
	if n < MinOptimizeMinReviews {
		// The read path clamps to the floor as well: the settings row may come from a direct database write, an old version or a write that bypassed the form,
		// so form validation cannot be assumed to have run. Note this differs from the default fallback above -- here the value is legal but too low,
		// so it is clamped to the floor instead of being reset to the default.
		return MinOptimizeMinReviews, nil
	}
	return n, nil
}

// ErrPresetWeightsIDRequired means no preset primary key was given when resetting to the default weights.
var ErrPresetWeightsIDRequired = errors.New("reset preset weights: id is required")

// ResetPresetWeights clears the weights, timestamp and sample count together.
// A partial reset would leave stale training metadata on the preset.
func (s *PresetStore) ResetPresetWeights(ctx context.Context, actorUserID, presetID uint64) error {
	if presetID == 0 {
		return ErrPresetWeightsIDRequired
	}
	existing, err := s.ByID(ctx, presetID)
	if err != nil {
		return err
	}
	if err := requirePresetOwner(existing, actorUserID); err != nil {
		return err
	}
	// nil is written explicitly through a map: GORM does not skip zero values on map updates, so this really sets the column to NULL.
	updates := map[string]any{
		"weights_json":         nil,
		"weights_optimized_at": nil,
		"weights_review_count": nil,
		"updated_at":           time.Now().UTC(),
	}
	if err := s.db.WithContext(ctx).Model(&Preset{}).Where("id = ?", presetID).Updates(updates).Error; err != nil {
		return fmt.Errorf("reset preset weights: %w", err)
	}
	return nil
}
