package store

import (
	"context"
	"testing"
	"time"

	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/notetype"
)

// cleanupConfig is a normal note type with two templates: the forward card renders Front, the reverse card renders Back.
func cleanupConfig() notetype.Config {
	return notetype.Config{
		Kind: notetype.KindNormal,
		Fields: []notetype.Field{
			{ID: "f-front", Name: "Front"},
			{ID: "f-back", Name: "Back"},
		},
		Templates: []notetype.Template{
			{ID: "t-forward", Name: "Forward", QFormat: "{{Front}}", AFormat: "{{Back}}"},
			{ID: "t-reverse", Name: "Reverse", QFormat: "{{Back}}", AFormat: "{{Front}}"},
		},
		CSS:         ".card { color: black; }",
		SortFieldID: "f-front",
	}
}

// clozeConfig is a cloze note type: one template over the Text field, so a change that crosses the kind boundary is
// refused before a card could be moved into the other kind's card-generation rule.
func clozeConfig() notetype.Config {
	return notetype.Config{
		Kind: notetype.KindCloze,
		Fields: []notetype.Field{
			{ID: "c-text", Name: "Text"},
			{ID: "c-extra", Name: "Back Extra"},
		},
		Templates: []notetype.Template{
			{ID: "c-cloze", Name: "Cloze", QFormat: "{{cloze:Text}}", AFormat: "{{cloze:Text}}<br>{{Back Extra}}"},
		},
		CSS:         ".cloze { font-weight: bold; }",
		SortFieldID: "c-text",
	}
}

// createType writes a note type with the given config and returns its row.
func createType(t *testing.T, db *gorm.DB, deckID uint64, name string, cfg notetype.Config) NoteType {
	t.Helper()
	nt := NoteType{DeckID: deckID, Name: name}
	if err := NewNoteTypeStore(db).Create(context.Background(), &nt, cfg); err != nil {
		t.Fatalf("create note type %q: %v", name, err)
	}
	return nt
}

// seedProgress writes one card_state and one review row for a card, so a test can prove a content operation kept them.
func seedProgress(t *testing.T, db *gorm.DB, userID, cardID uint64) {
	t.Helper()
	state := CardState{CardID: cardID, UserID: userID, State: "review", Reps: 3, Version: 0}
	if err := db.Create(&state).Error; err != nil {
		t.Fatalf("create card state for card %d: %v", cardID, err)
	}
	now := time.Now().UTC()
	review := Review{
		CardID: cardID, UserID: userID, Rating: 3, GradeSource: "self",
		ReviewedAt: now, ReviewDay: "2026-10-31", StateBefore: 2,
	}
	if err := db.Create(&review).Error; err != nil {
		t.Fatalf("create review for card %d: %v", cardID, err)
	}
}
