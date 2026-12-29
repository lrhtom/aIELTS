package jobs

import (
	"context"
	"fmt"
	"time"

	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// Store wraps the jobs table; the model reuses internal/store.Job to avoid duplicate definitions (AGENTS.md §2.4:
// one model serves the business layer, GORM and JSON at the same time).
type Store struct {
	db *gorm.DB
}

// NewStore builds the job store.
func NewStore(db *gorm.DB) *Store { return &Store{db: db} }

// CreateQueued writes a queued job row and returns it.
func (s *Store) CreateQueued(ctx context.Context, kind string, targetID *uint64, at time.Time) (*store.Job, error) {
	job := store.Job{
		Kind:      kind,
		TargetID:  targetID,
		Trigger:   store.Ptr(TriggerUser),
		Status:    StatusQueued,
		CreatedAt: at.UTC(),
	}
	if err := s.db.WithContext(ctx).Create(&job).Error; err != nil {
		return nil, fmt.Errorf("create job: %w", err)
	}
	return &job, nil
}

// ByID reads a job by primary key.
func (s *Store) ByID(ctx context.Context, id uint64) (*store.Job, error) {
	return s.byID(s.db.WithContext(ctx), id)
}

// byID reads a job through the caller's handle, so a terminal write inside a transaction sees its own snapshot.
func (s *Store) byID(db *gorm.DB, id uint64) (*store.Job, error) {
	var job store.Job
	if err := db.First(&job, "id = ?", id).Error; err != nil {
		return nil, fmt.Errorf("load job %d: %w", id, err)
	}
	return &job, nil
}

// ByPublicID reads a job by its public id; an empty string counts as not found, and never matches an old row whose public_id is empty.
func (s *Store) ByPublicID(ctx context.Context, publicID string) (*store.Job, error) {
	if publicID == "" {
		return nil, fmt.Errorf("load job %q: %w", publicID, gorm.ErrRecordNotFound)
	}
	var job store.Job
	if err := s.db.WithContext(ctx).First(&job, "public_id = ?", publicID).Error; err != nil {
		return nil, fmt.Errorf("load job %q: %w", publicID, err)
	}
	return &job, nil
}

// Active returns the currently unfinished job (queued or running); (nil, nil) when there is none.
// The single-concurrency decision depends on it: as long as an unfinished job exists, a new enqueue must be refused.
func (s *Store) Active(ctx context.Context) (*store.Job, error) {
	var job store.Job
	err := s.db.WithContext(ctx).
		Where("status IN ?", []string{StatusQueued, StatusRunning}).
		Order("id DESC").First(&job).Error
	if err != nil {
		if store.IsNotFound(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("find active job: %w", err)
	}
	return &job, nil
}

// List returns a page of jobs and the total count in descending id order, for the admin panel to page through.
// A non-empty kind keeps only rows of that kind. It must be limited: the jobs table keeps growing with every optimization
// and every recorded periodic round, and rendering everything at once would drag the page down.
func (s *Store) List(ctx context.Context, kind string, limit, offset int) ([]store.Job, int64, error) {
	if limit <= 0 {
		limit = 20
	}
	scope := func() *gorm.DB {
		q := s.db.WithContext(ctx).Model(&store.Job{})
		if kind != "" {
			q = q.Where("kind = ?", kind)
		}
		return q
	}
	var total int64
	if err := scope().Count(&total).Error; err != nil {
		return nil, 0, fmt.Errorf("count jobs: %w", err)
	}
	var jobs []store.Job
	if err := scope().
		Order("id DESC").
		Limit(limit).
		Offset(offset).
		Find(&jobs).Error; err != nil {
		return nil, 0, fmt.Errorf("list jobs: %w", err)
	}
	return jobs, total, nil
}
