package store

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// A durable receipt contains identifiers only. Content and scores must always
// be fetched through Classes, which checks current membership and publication.
type ClassEvent struct {
	ID           uint64     `gorm:"primaryKey" json:"sequence"`
	EventID      string     `gorm:"uniqueIndex;size:36" json:"id"`
	ClassroomID  string     `gorm:"size:36;index" json:"classroomId"`
	SubmissionID string     `gorm:"size:36" json:"submissionId"`
	StudentID    string     `gorm:"size:36;index" json:"-"`
	Action       string     `gorm:"size:32" json:"action"`
	CreatedAt    time.Time  `json:"createdAt"`
	DeliveredAt  *time.Time `gorm:"index" json:"-"`
	PublishedAt  *int64     `json:"publishedAt,omitempty"`
}

type ClassReceipt struct {
	EventID    string `gorm:"primaryKey;size:36" json:"id"`
	ReceivedAt time.Time
	Deliveries uint64 `gorm:"not null;default:1"`
}

func queueEvent(tx *gorm.DB, room string, sub Submission, action string) error {
	return tx.Create(&ClassEvent{EventID: uuid.NewString(), ClassroomID: room, SubmissionID: sub.ID, StudentID: sub.StudentID, Action: action, PublishedAt: sub.PublishedAt, CreatedAt: time.Now().UTC()}).Error
}

func RecordReceipt(ctx context.Context, db *gorm.DB, id string) error {
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var event ClassEvent
		if err := tx.Where("event_id = ?", id).Take(&event).Error; err != nil {
			return err
		}
		if event.EventID != id {
			return errors.New("invalid event id")
		}
		// Keep the first receipt and count redelivery attempts for diagnostics.
		return tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "event_id"}},
			DoUpdates: clause.Assignments(map[string]any{"deliveries": gorm.Expr("class_receipts.deliveries + 1")}),
		}).Create(&ClassReceipt{EventID: id, ReceivedAt: time.Now().UTC(), Deliveries: 1}).Error
	})
}

func ReadEvents(ctx context.Context, db *gorm.DB, u *User, after uint64) ([]ClassEvent, error) {
	if u == nil || u.Status != StatusActive {
		return nil, ErrClassDenied
	}
	q := db.WithContext(ctx)
	rooms := q.Model(&Classroom{}).Select("id").Where("archived = ?", false)
	member := q.Model(&ClassMember{}).Select("classroom_id").Where("user_id = ? AND role = ?", u.PublicID, "student")
	student := q.Where("student_id = ? AND classroom_id IN (?)", u.PublicID, member)
	if IsInstructor(ctx, db, u.ID) {
		student = student.Or("classroom_id IN (?)", q.Model(&Classroom{}).Select("id").Where("teacher_id = ?", u.PublicID))
	}
	var events []ClassEvent
	err := q.Where("id > ? AND classroom_id IN (?)", after, rooms).Where(student).Order("id").Limit(100).Find(&events).Error
	return events, err
}
