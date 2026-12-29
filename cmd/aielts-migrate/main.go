// Command aielts-migrate imports an offline snapshot or binds one verified
// legacy account. No HTTP request can create a binding.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"

	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

func run(ctx context.Context) error {
	owner := flag.Uint64("verified-owner", 0, "legacy owner after manual identity verification")
	target := flag.String("target", "", "existing account public UUID")
	flag.Parse()
	if flag.NArg() != 1 {
		return fmt.Errorf("expected import, project, bind, provision, check or activate")
	}
	if os.Getenv("DB_DRIVER") != "mysql" {
		return fmt.Errorf("migration requires DB_DRIVER=mysql")
	}
	codec, err := store.NewSecretCodec(os.Getenv("ENCRYPTION_KEY"))
	if err != nil {
		return err
	}
	db, err := store.Open("mysql", os.Getenv("DB_DSN"))
	if err != nil {
		return err
	}
	pool, err := db.DB()
	if err != nil {
		return err
	}
	defer pool.Close()
	switch flag.Arg(0) {
	case "check":
		var bindings []store.LegacyBinding
		if err := db.WithContext(ctx).Find(&bindings).Error; err != nil {
			return err
		}
		var count int64
		if err := db.Model(&store.LegacyProjection{}).Count(&count).Error; err != nil {
			return err
		}
		if len(bindings) == 0 || int64(len(bindings)) != count {
			return fmt.Errorf("incomplete account mappings")
		}
		var questions, writing, plans, transactions int
		for _, b := range bindings {
			if _, err := store.NewUserStore(db).ByID(ctx, b.UserID); err != nil {
				return err
			}
			doc, err := store.LoadStudy(ctx, db, codec, b.UserID, "learning")
			if err != nil {
				return err
			}
			var study struct{ Plans []json.RawMessage }
			if json.Unmarshal(doc.Data, &study) != nil {
				return fmt.Errorf("invalid learning record")
			}
			plans += len(study.Plans)
			wallet, err := store.LoadStudy(ctx, db, codec, b.UserID, "wallet")
			if err != nil {
				return err
			}
			var funds store.Wallet
			if json.Unmarshal(wallet.Data, &funds) != nil {
				return fmt.Errorf("invalid wallet")
			}
			transactions += len(funds.Transactions)
			items, err := store.LoadLegacyQuestions(ctx, db, codec, b.UserID, 0)
			if err != nil {
				return err
			}
			questions += len(items)
			records, err := store.LoadLegacyWriting(ctx, db, codec, b.UserID, 0)
			if err != nil {
				return err
			}
			writing += len(records)
		}
		log.Printf("verified %d accounts, %d plans, %d transactions, %d practice records, %d writing records", count, plans, transactions, questions, writing)
		return nil
	case "provision":
		count, err := store.ProvisionLegacy(ctx, db, codec)
		if err == nil {
			log.Printf("provisioned %d isolated accounts", count)
		}
		return err
	case "activate":
		var input struct{ Username, Password string }
		if json.NewDecoder(os.Stdin).Decode(&input) != nil {
			return fmt.Errorf("invalid activation data")
		}
		if err := auth.ValidatePasswordPolicy(input.Password); err != nil {
			return err
		}
		hash, err := auth.DefaultPasswordHasher().Hash(input.Password)
		if err != nil {
			return err
		}
		return store.ActivateLegacy(ctx, db, input.Username, hash)
	case "import":
		if *owner != 0 || *target != "" {
			return fmt.Errorf("cannot bind during import")
		}
		if _, err := store.Sync(ctx, db, store.BuiltinMigrations); err != nil {
			return err
		}
		count, err := store.ImportLegacy(ctx, db, codec, os.Stdin)
		if err != nil {
			return err
		}
		log.Printf("verified %d encrypted records including media", count)
		return nil
	case "project":
		if *owner != 0 || *target != "" {
			return fmt.Errorf("cannot bind during projection")
		}
		if _, err := store.Sync(ctx, db, store.BuiltinMigrations); err != nil {
			return err
		}
		count, err := store.ProjectAccounts(ctx, db, codec, os.Stdin)
		if err != nil {
			return err
		}
		log.Printf("verified %d unbound account projections", count)
		return nil
	case "bind":
		return store.BindLegacy(ctx, db, codec, *owner, *target)
	default:
		return fmt.Errorf("unknown migration operation")
	}
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if err := run(ctx); err != nil {
		log.Fatal(err)
	}
}
