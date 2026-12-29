package store

// There is one replaceable public version per skill. Keep the revision after
// withdrawal so an older admin screen cannot accidentally republish it.
type PracticePublication struct {
	Skill    string `gorm:"primaryKey;size:16"`
	Revision uint64
	Source   string `gorm:"size:128"`
	Content  string
}
