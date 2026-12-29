package store

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/lrhtom/aIELTS_backend/internal/notetype"
)

// clozeMetadataConfig is a valid cloze config that grades cloze blanks and has no metadata
// field yet. The write paths must add the field through notetype.EnsureMetadataField.
func clozeMetadataConfig() notetype.Config {
	return notetype.Config{
		Kind:        notetype.KindCloze,
		Fields:      []notetype.Field{{ID: "text", Name: "text", Font: "Arial", FontSize: 20}},
		Templates:   []notetype.Template{{ID: "cloze", Name: "Cloze", QFormat: "{{cloze:text}}{{type:cloze:text}}", AFormat: "{{cloze:text}}", Answer: &notetype.AnswerSpec{Control: "cloze_blanks", Bindings: map[string]string{"text": "text"}}}},
		CSS:         ".card {}",
		SortFieldID: "text",
	}
}

func metadataFieldOf(t *testing.T, cfg notetype.Config) notetype.Field {
	t.Helper()
	for _, field := range cfg.Fields {
		if field.Name == notetype.MetadataFieldName {
			return field
		}
	}
	return notetype.Field{}
}

func TestMetadataFieldOnCreate(t *testing.T) {
	for driver, db := range packageDatabases(t) {
		t.Run(driver, func(t *testing.T) {
			if err := db.AutoMigrate(AllModels()...); err != nil {
				t.Fatal(err)
			}
			ctx := context.Background()
			owner := seedUsers(t, db, "metadata_builtin_"+driver)[0]
			deck := seedDeck(t, db, owner)

			cfg := clozeMetadataConfig()
			nt := NoteType{DeckID: deck, Name: "Cloze custom"}
			if err := NewNoteTypeStore(db).Create(ctx, &nt, cfg); err != nil {
				t.Fatalf("create cloze note type: %v", err)
			}
			stored, err := nt.Config()
			if err != nil {
				t.Fatal(err)
			}
			field := metadataFieldOf(t, stored)
			if field.ID == "" {
				t.Fatalf("created cloze type has no metadata field: %+v", stored.Fields)
			}
			if !field.PlainText || !field.Collapsed || !field.ExcludeFromSearch || !field.PreventDeletion {
				t.Errorf("created metadata field flags = %+v", field)
			}

			// A config that does not grade cloze blanks keeps its exact field list.
			normal := noteTypeConfig("Card 1")
			plain := NoteType{DeckID: deck, Name: "Plain"}
			if err := NewNoteTypeStore(db).Create(ctx, &plain, normal); err != nil {
				t.Fatalf("create normal note type: %v", err)
			}
			plainCfg, err := plain.Config()
			if err != nil {
				t.Fatal(err)
			}
			if field := metadataFieldOf(t, plainCfg); field.ID != "" {
				t.Errorf("non-cloze type gained metadata field %+v", field)
			}
		})
	}
}

// TestMetadataBindingRefused proves an answer spec cannot bind any role to the reserved field.
func TestMetadataBindingRefused(t *testing.T) {
	db := openMigrationDB(t)
	if err := db.AutoMigrate(AllModels()...); err != nil {
		t.Fatal(err)
	}
	cfg := clozeMetadataConfig()
	cfg.Fields = append(cfg.Fields, notetype.Field{ID: "meta-id", Name: notetype.MetadataFieldName})
	cfg.Templates[0].Answer.Bindings = map[string]string{"text": "text", "extra": "meta-id"}
	nt := NoteType{DeckID: 1, Name: "Bad binding"}
	err := NewNoteTypeStore(db).Create(context.Background(), &nt, cfg)
	var validation *notetype.ValidationError
	if !errors.As(err, &validation) || validation.Rule != notetype.RuleAnswerSpec {
		t.Fatalf("create with a metadata binding = %v, want RuleAnswerSpec", err)
	}
}

// TestEnsureClozeMetadataFieldMigration covers the stored-data migration on both databases:
// a missing field is appended, an existing field keeps its id and values, a corrupt config is
// skipped, and a second run writes nothing.
func TestEnsureClozeMetadataFieldMigration(t *testing.T) {
	for driver, db := range testDatabases(t) {
		t.Run(driver, func(t *testing.T) {
			if err := db.AutoMigrate(AllModels()...); err != nil {
				t.Fatal(err)
			}
			seed := func(name string, cfg notetype.Config, version int) NoteType {
				raw, err := json.Marshal(cfg)
				if err != nil {
					t.Fatal(err)
				}
				row := NoteType{DeckID: 1, Name: name, ConfigJSON: string(raw), Version: version, CreatedAt: time.Now().UTC(), UpdatedAt: time.Now().UTC()}
				if err := db.Create(&row).Error; err != nil {
					t.Fatalf("seed note type %q: %v", name, err)
				}
				return row
			}

			missing := seed("missing", clozeMetadataConfig(), 3)
			existing := clozeMetadataConfig()
			existing.Fields = append(existing.Fields, notetype.Field{ID: "meta-id", Name: notetype.MetadataFieldName, Description: "keep me", Font: "Courier"})
			existingRow := seed("existing", existing, 7)
			nonCloze := seed("normal", noteTypeConfig("Card 1"), 2)
			corrupt := NoteType{DeckID: 1, Name: "corrupt", ConfigJSON: `{not json`, Version: 5, CreatedAt: time.Now().UTC(), UpdatedAt: time.Now().UTC()}
			if err := db.Create(&corrupt).Error; err != nil {
				t.Fatalf("seed corrupt note type: %v", err)
			}

			if err := ensureClozeMetadataField(db); err != nil {
				t.Fatalf("ensureClozeMetadataField: %v", err)
			}
			read := func(id uint64) NoteType {
				var row NoteType
				if err := db.First(&row, id).Error; err != nil {
					t.Fatalf("read note type %d: %v", id, err)
				}
				return row
			}
			missingRow := read(missing.ID)
			if missingRow.Version != 4 {
				t.Errorf("migrated version = %d, want 4", missingRow.Version)
			}
			missingCfg, err := missingRow.Config()
			if err != nil {
				t.Fatal(err)
			}
			field := metadataFieldOf(t, missingCfg)
			if field.ID != notetype.MetadataFieldName {
				t.Fatalf("migrated metadata field = %+v, want id %q", field, notetype.MetadataFieldName)
			}
			if !field.PlainText || !field.Collapsed || !field.ExcludeFromSearch || !field.PreventDeletion {
				t.Errorf("migrated flags = %+v, want all four set", field)
			}

			existingRowAfter := read(existingRow.ID)
			if existingRowAfter.Version != 8 {
				t.Errorf("existing-field version = %d, want 8", existingRowAfter.Version)
			}
			existingCfg, err := existingRowAfter.Config()
			if err != nil {
				t.Fatal(err)
			}
			kept := metadataFieldOf(t, existingCfg)
			if kept.ID != "meta-id" || kept.Description != "keep me" || kept.Font != "Courier" {
				t.Errorf("existing metadata field = %+v, want id, description and font preserved", kept)
			}
			if !kept.PlainText || !kept.Collapsed || !kept.ExcludeFromSearch || !kept.PreventDeletion {
				t.Errorf("existing metadata flags = %+v, want all four set", kept)
			}

			if got := read(nonCloze.ID); got.Version != 2 {
				t.Errorf("non-cloze version changed to %d", got.Version)
			}
			if got := read(corrupt.ID); got.ConfigJSON != `{not json` || got.Version != 5 {
				t.Errorf("corrupt config row changed: %+v", got)
			}

			// A second run finds every eligible row already correct and writes nothing.
			before := map[uint64]int{}
			var rows []NoteType
			if err := db.Find(&rows).Error; err != nil {
				t.Fatal(err)
			}
			for _, row := range rows {
				before[row.ID] = row.Version
			}
			if err := ensureClozeMetadataField(db); err != nil {
				t.Fatalf("second ensureClozeMetadataField: %v", err)
			}
			if err := db.Find(&rows).Error; err != nil {
				t.Fatal(err)
			}
			for _, row := range rows {
				if got := before[row.ID]; got != row.Version {
					t.Errorf("second run changed note type %d version %d -> %d", row.ID, got, row.Version)
				}
			}
		})
	}
}
