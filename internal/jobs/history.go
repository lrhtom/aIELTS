// Package jobs records worker activity and reads job history for administrators.
package jobs

import "errors"

// These values must continue to match existing rows in the jobs table.
const (
	KindOptimize    = "optimize"
	TriggerUser     = "user"
	StatusQueued    = "queued"
	StatusRunning   = "running"
	StatusSucceeded = "succeeded"
	StatusFailed    = "failed"
)

var ErrNotRunning = errors.New("job is not running")
