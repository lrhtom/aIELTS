package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrClassDenied = errors.New("class access denied")
var ErrClassInput = errors.New("invalid classroom command")

type Instructor struct {
	UserID    uint64 `gorm:"primaryKey;autoIncrement:false"`
	CreatedAt time.Time
}

func IsInstructor(ctx context.Context, db *gorm.DB, id uint64) bool {
	var count int64
	return db.WithContext(ctx).Model(&Instructor{}).Where("user_id = ?", id).Count(&count).Error == nil && count == 1
}

type Classroom struct {
	ID              string          `gorm:"primaryKey;size:36" json:"id"`
	Name            string          `json:"name"`
	Description     string          `json:"description"`
	TeacherID       string          `gorm:"size:36;index" json:"teacherId"`
	TeacherName     string          `json:"teacherName"`
	InviteCode      string          `gorm:"size:32;uniqueIndex" json:"inviteCode,omitempty"`
	InviteExpiresAt int64           `json:"inviteExpiresAt,omitempty"`
	Archived        bool            `json:"archived"`
	Members         []ClassMember   `gorm:"-" json:"members"`
	Resources       []ClassResource `gorm:"-" json:"resources"`
	Assignments     []Assignment    `gorm:"-" json:"assignments"`
}

type ClassMember struct {
	ClassroomID string `gorm:"size:36;primaryKey" json:"-"`
	UserID      string `gorm:"size:36;primaryKey;index" json:"userId"`
	Name        string `json:"name"`
	Role        string `json:"role"`
	JoinedAt    int64  `json:"joinedAt"`
}

type ClassResource struct {
	ID               string `gorm:"size:36;primaryKey" json:"id"`
	ClassroomID      string `gorm:"size:36;index" json:"-"`
	Version          int    `json:"version"`
	Title            string `json:"title"`
	Skill            string `json:"skill"`
	Summary          string `json:"summary"`
	AnswerKeyPrivate string `json:"answerKeyPrivate,omitempty"`
	CreatedAt        int64  `gorm:"autoCreateTime:false" json:"createdAt"`
}

type Assignment struct {
	ID              string       `gorm:"size:36;primaryKey" json:"id"`
	ClassroomID     string       `gorm:"size:36;index" json:"classroomId"`
	ResourceID      string       `json:"resourceId"`
	ResourceVersion int          `json:"resourceVersion"`
	Title           string       `json:"title"`
	Skill           string       `json:"skill"`
	Instructions    string       `json:"instructions"`
	OpenAt          int64        `json:"openAt"`
	DueAt           int64        `json:"dueAt"`
	AllowLate       bool         `json:"allowLate"`
	MaxAttempts     int          `json:"maxAttempts"`
	RecipientIDs    []string     `gorm:"serializer:json" json:"recipientIds"`
	Submissions     []Submission `gorm:"-" json:"submissions"`
}

type Submission struct {
	ID               string       `gorm:"size:36;primaryKey" json:"id"`
	AssignmentID     string       `gorm:"size:36;uniqueIndex:idx_submission_attempt" json:"assignmentId"`
	StudentID        string       `gorm:"size:36;uniqueIndex:idx_submission_attempt" json:"studentId"`
	StudentName      string       `json:"studentName"`
	AttemptNo        int          `gorm:"uniqueIndex:idx_submission_attempt" json:"attemptNo"`
	SubmittedAt      int64        `json:"submittedAt"`
	IsLate           bool         `json:"isLate"`
	Content          string       `json:"content"`
	Status           string       `json:"status"`
	ScoreDraft       *float64     `json:"scoreDraft"`
	CommentDraft     string       `json:"commentDraft"`
	PublishedScore   *float64     `json:"publishedScore"`
	PublishedComment string       `json:"publishedComment"`
	PublishedAt      *int64       `json:"publishedAt"`
	AIDraftFeedback  string       `json:"aiDraftFeedback"`
	AuditLog         []GradeEvent `gorm:"serializer:json" json:"auditLog"`
}

type GradeEvent struct {
	At     int64  `json:"at"`
	Actor  string `json:"actor"`
	Action string `json:"action"`
	Detail string `json:"detail"`
}

type ClassCommand struct {
	Action              string
	ClassID             string
	Code                string
	Name                string
	Description         string
	MemberID            string
	Skill               string
	Rubric              string
	ResourceID          string
	DueAt               int64
	AllowLate           bool
	MaxAttempts         int
	AssignmentID        string
	AttemptNo           int
	Content             string
	SubmissionID        string
	Score               *float64
	Comment             string
	Reason              string
	ExpectedPublishedAt *int64
}

func includesUser(ids []string, user string) bool {
	for _, id := range ids {
		if id == user {
			return true
		}
	}
	return false
}

// Access is checked in SQL before loading the roster or answer keys. Students
// only see their own assignments and final grades, even when also instructors.
func Classes(ctx context.Context, db *gorm.DB, u *User, teaching bool) ([]Classroom, error) {
	q := db.WithContext(ctx)
	var rooms []Classroom
	filter := q.Where("teacher_id = ?", u.PublicID)
	if teaching {
		if !IsInstructor(ctx, db, u.ID) {
			return nil, ErrClassDenied
		}
	} else {
		ids := q.Model(&ClassMember{}).Select("classroom_id").Where("user_id = ? AND role = ?", u.PublicID, "student")
		filter = q.Where("id IN (?)", ids)
	}
	if err := filter.Find(&rooms).Error; err != nil {
		return nil, err
	}
	for i := range rooms {
		room := &rooms[i]
		room.Resources = []ClassResource{}
		room.Assignments = []Assignment{}
		members := q.Where("classroom_id = ?", room.ID)
		if teaching {
			if err := q.Where("classroom_id = ?", room.ID).Order("created_at DESC").Find(&room.Resources).Error; err != nil {
				return nil, err
			}
		} else {
			room.InviteCode = ""
			room.InviteExpiresAt = 0
			members = members.Where("user_id = ?", u.PublicID)
		}
		if err := members.Find(&room.Members).Error; err != nil {
			return nil, err
		}
		var tasks []Assignment
		if err := q.Where("classroom_id = ?", room.ID).Order("open_at DESC").Find(&tasks).Error; err != nil {
			return nil, err
		}
		for _, a := range tasks {
			submissions := q.Where("assignment_id = ?", a.ID)
			if !teaching {
				if !includesUser(a.RecipientIDs, u.PublicID) || a.OpenAt > time.Now().UnixMilli() {
					continue
				}
				a.RecipientIDs = []string{u.PublicID}
				submissions = submissions.Where("student_id = ?", u.PublicID).
					Select("id", "assignment_id", "student_id", "student_name", "attempt_no", "submitted_at", "is_late", "content", "status", "published_score", "published_comment", "published_at")
			}
			if err := submissions.Order("submitted_at DESC").Find(&a.Submissions).Error; err != nil {
				return nil, err
			}
			room.Assignments = append(room.Assignments, a)
		}
	}
	return rooms, nil
}

func invite() string { return strings.ToUpper(strings.ReplaceAll(uuid.NewString(), "-", "")[:16]) }

func ChangeClass(ctx context.Context, db *gorm.DB, u *User, in ClassCommand) error {
	if u == nil || u.PublicID == "" || u.Status != StatusActive {
		return ErrClassDenied
	}
	now := time.Now().UTC().UnixMilli()
	expires := now + 7*24*time.Hour.Milliseconds()
	name := strings.TrimSpace(in.Name)
	display := u.DisplayName
	if display == "" {
		display = u.Username
	}
	if len(name) > 512 || len(in.Content) > 128<<10 || len(in.Description) > 64<<10 || len(in.Comment) > 64<<10 {
		return ErrClassInput
	}
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if in.Action == "grant" || in.Action == "revoke" {
			if u.Role != RoleAdmin {
				return ErrClassDenied
			}
			var target User
			if err := tx.Where("public_id = ? AND status = ?", in.MemberID, StatusActive).Take(&target).Error; err != nil {
				return err
			}
			instructor := Instructor{UserID: target.ID}
			if in.Action == "grant" {
				if err := tx.Create(&instructor).Error; err != nil {
					return err
				}
			} else if err := tx.Delete(&instructor).Error; err != nil {
				return err
			}
			return tx.Create(&AuditLog{UserID: &u.ID, Action: "instructor." + in.Action, TargetID: &target.ID, CreatedAt: time.Now().UTC()}).Error
		}
		teacher := in.Action != "join" && in.Action != "submit"
		if teacher && !IsInstructor(ctx, tx, u.ID) {
			return ErrClassDenied
		}
		if in.Action == "create" {
			if name == "" {
				return ErrClassInput
			}
			room := Classroom{ID: uuid.NewString(), Name: name, Description: in.Description, TeacherID: u.PublicID, TeacherName: display, InviteCode: invite(), InviteExpiresAt: expires}
			if err := tx.Create(&room).Error; err != nil {
				return err
			}
			return tx.Create(&ClassMember{ClassroomID: room.ID, UserID: u.PublicID, Name: display, Role: "teacher", JoinedAt: now}).Error
		}
		var room Classroom
		lookup := tx.Clauses(clause.Locking{Strength: "UPDATE"})
		if in.Action == "join" {
			lookup = lookup.Where("invite_code = ? AND invite_expires_at > ?", strings.ToUpper(strings.TrimSpace(in.Code)), now)
		} else {
			lookup = lookup.Where("id = ?", in.ClassID)
		}
		if err := lookup.Take(&room).Error; err != nil {
			return err
		}
		if room.Archived || teacher && room.TeacherID != u.PublicID {
			return ErrClassDenied
		}
		switch in.Action {
		case "join":
			if room.TeacherID == u.PublicID {
				return ErrClassDenied
			}
			return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&ClassMember{ClassroomID: room.ID, UserID: u.PublicID, Name: display, Role: "student", JoinedAt: now}).Error
		case "remove":
			return tx.Where("classroom_id = ? AND user_id = ? AND role = ?", room.ID, in.MemberID, "student").Delete(&ClassMember{}).Error
		case "rotate":
			return tx.Model(&room).Updates(map[string]any{"invite_code": invite(), "invite_expires_at": expires}).Error
		case "archive":
			return tx.Model(&room).Update("archived", true).Error
		case "resource":
			if name == "" || !includesUser([]string{"writing", "speaking", "listening", "reading", "vocab", "mock"}, in.Skill) {
				return ErrClassInput
			}
			return tx.Create(&ClassResource{ID: uuid.NewString(), ClassroomID: room.ID, Title: name, Skill: in.Skill, Summary: in.Description, AnswerKeyPrivate: in.Rubric, Version: 1, CreatedAt: now}).Error
		case "assign":
			if name == "" || in.DueAt <= now || in.MaxAttempts < 1 || in.MaxAttempts > 5 {
				return ErrClassInput
			}
			resource := ClassResource{ID: "custom", Version: 1, Skill: "writing", Summary: name}
			if in.ResourceID != "" {
				resource = ClassResource{}
				if err := tx.Where("id = ? AND classroom_id = ?", in.ResourceID, room.ID).Take(&resource).Error; err != nil {
					return err
				}
			}
			var ids []string
			if err := tx.Model(&ClassMember{}).Where("classroom_id = ? AND role = ?", room.ID, "student").Pluck("user_id", &ids).Error; err != nil {
				return err
			}
			if len(ids) == 0 {
				return ErrClassInput
			}
			return tx.Create(&Assignment{ID: uuid.NewString(), ClassroomID: room.ID, Title: name, ResourceID: resource.ID, ResourceVersion: resource.Version, Skill: resource.Skill, Instructions: resource.Summary, OpenAt: now, DueAt: in.DueAt, MaxAttempts: in.MaxAttempts, AllowLate: in.AllowLate, RecipientIDs: ids}).Error
		case "submit", "grade", "return", "draft":
			var a Assignment
			if err := tx.Where("id = ? AND classroom_id = ?", in.AssignmentID, room.ID).Take(&a).Error; err != nil {
				return err
			}
			if in.Action == "submit" {
				if !includesUser(a.RecipientIDs, u.PublicID) || now < a.OpenAt || now > a.DueAt && !a.AllowLate {
					return ErrClassDenied
				}
				if in.AttemptNo < 1 || in.AttemptNo > a.MaxAttempts || strings.TrimSpace(in.Content) == "" {
					return ErrClassInput
				}
				var member ClassMember
				if err := tx.Where("classroom_id = ? AND user_id = ? AND role = ?", room.ID, u.PublicID, "student").Take(&member).Error; err != nil {
					return err
				}
				var previous []Submission
				if err := tx.Where("assignment_id = ? AND student_id = ?", a.ID, u.PublicID).Order("attempt_no").Find(&previous).Error; err != nil {
					return err
				}
				if in.AttemptNo <= len(previous) && previous[in.AttemptNo-1].Content == in.Content {
					return nil
				}
				if in.AttemptNo != len(previous)+1 {
					return ErrVersionConflict
				}
				sub := Submission{ID: uuid.NewString(), AssignmentID: a.ID, StudentID: u.PublicID, StudentName: display, AttemptNo: in.AttemptNo, SubmittedAt: now, IsLate: now > a.DueAt, Content: in.Content, Status: "submitted", AuditLog: []GradeEvent{{At: now, Actor: u.PublicID, Action: "submit"}}}
				if err := tx.Create(&sub).Error; err != nil {
					return err
				}
				return queueEvent(tx, room.ID, sub, in.Action)
			}
			var sub Submission
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND assignment_id = ?", in.SubmissionID, a.ID).Take(&sub).Error; err != nil {
				return err
			}
			if (sub.PublishedAt == nil) != (in.ExpectedPublishedAt == nil) || sub.PublishedAt != nil && *sub.PublishedAt != *in.ExpectedPublishedAt {
				return ErrVersionConflict
			}
			if in.Score != nil && (*in.Score < 0 || *in.Score > 9) {
				return ErrClassInput
			}
			sub.ScoreDraft = in.Score
			sub.CommentDraft = in.Comment
			detail := in.Reason
			switch in.Action {
			case "grade":
				if in.Score == nil || sub.PublishedAt != nil && strings.TrimSpace(in.Reason) == "" {
					return ErrClassInput
				}
				if sub.PublishedAt != nil && now <= *sub.PublishedAt {
					now = *sub.PublishedAt + 1
				}
				detail = fmt.Sprintf("%.1f %s", *in.Score, in.Reason)
				sub.Status = "graded"
				sub.PublishedScore = in.Score
				sub.PublishedComment = in.Comment
				sub.PublishedAt = &now
			case "return":
				if sub.PublishedAt != nil {
					return ErrClassInput
				}
				sub.Status = "returned"
				sub.PublishedComment = in.Comment
			case "draft":
				sub.AIDraftFeedback = in.Comment
			}
			sub.AuditLog = append(sub.AuditLog, GradeEvent{At: now, Actor: u.PublicID, Action: in.Action, Detail: detail})
			if err := tx.Save(&sub).Error; err != nil {
				return err
			}
			if in.Action == "draft" {
				return nil
			}
			return queueEvent(tx, room.ID, sub, in.Action)
		default:
			return ErrClassInput
		}
	})
}
