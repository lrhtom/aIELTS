package store

import (
	"context"
	"testing"

	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/notetype"
)

// stockNoteTypeID returns the deck's note type id for one aIELTS stock kind, creating it when the deck has none.
// Tests that write notes name a note type, so this keeps the seeding of a note to one line.
func stockNoteTypeID(t *testing.T, db *gorm.DB, deckID uint64, kind string) uint64 {
	t.Helper()
	stock, ok := notetype.AIELTSStockByKind(kind)
	if !ok {
		t.Fatalf("unknown stock kind %q", kind)
	}
	types, err := NewNoteTypeStore(db).ListByDeck(context.Background(), deckID)
	if err != nil {
		t.Fatalf("list note types of deck %d: %v", deckID, err)
	}
	for i := range types {
		if cfg, err := types[i].Config(); err == nil && notetype.AIELTSStockKindFor(cfg) == kind {
			return types[i].ID
		}
	}
	nt := &NoteType{DeckID: deckID, Name: stock.Name}
	if err := NewNoteTypeStore(db).Create(context.Background(), nt, stock.Config); err != nil {
		t.Fatalf("create note type for kind %q: %v", kind, err)
	}
	return nt.ID
}

// noteOfKind builds an unsaved note of one aIELTS stock kind for the deck.
func noteOfKind(t *testing.T, db *gorm.DB, deckID uint64, kind string) *Note {
	t.Helper()
	return &Note{DeckID: deckID, NoteTypeID: Ptr(stockNoteTypeID(t, db, deckID, kind))}
}
