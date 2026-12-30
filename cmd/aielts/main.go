// Command aielts is the service's single entry point: one binary + subcommands.
// Dependencies are assembled explicitly here (AGENTS.md §2.4).
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"
	"syscall"

	"gorm.io/gorm"

	"github.com/lrhtom/aIELTS_backend/internal/auth"
	"github.com/lrhtom/aIELTS_backend/internal/compat"
	"github.com/lrhtom/aIELTS_backend/internal/config"
	"github.com/lrhtom/aIELTS_backend/internal/geoip"
	"github.com/lrhtom/aIELTS_backend/internal/jobs"
	"github.com/lrhtom/aIELTS_backend/internal/mail"
	"github.com/lrhtom/aIELTS_backend/internal/media"
	"github.com/lrhtom/aIELTS_backend/internal/retention"
	"github.com/lrhtom/aIELTS_backend/internal/store"
	"github.com/lrhtom/aIELTS_backend/internal/web"
	"github.com/lrhtom/aIELTS_backend/internal/worker"
)

// version is injected at build time: -ldflags "-X main.version=<tag>"; devVersion when nothing was injected.
var version = devVersion

// devVersion is the value used when no build version was injected; the externally displayed version then falls back to the VCS
// revision from the Go build info, so local development and untagged builds still show which commit they correspond to.
const devVersion = "dev"

// displayVersion returns the externally displayed program version. The `aielts version` subcommand and the frontend footer share
// this source, so the two never report different versions.
func displayVersion() string {
	info, _ := debug.ReadBuildInfo()
	return formatVersion(version, info)
}

// formatVersion combines the injected version with the Go build info into the displayed version:
//   - a release tag was injected (e.g. v0.1.4) → returned as-is;
//   - nothing injected (empty string or devVersion) → filled in from the VCS revision in the build info, shaped like dev (e223664),
//     plus a -dirty suffix when the worktree had uncommitted changes at build time;
//   - no VCS record in the build info (built outside a git worktree, or with -buildvcs=false) → returns devVersion.
func formatVersion(injected string, info *debug.BuildInfo) string {
	if injected != "" && injected != devVersion {
		return injected
	}
	revision, modified := vcsStamp(info)
	if revision == "" {
		return devVersion
	}
	short := revision
	if len(short) > 7 {
		short = short[:7]
	}
	if modified {
		short += "-dirty"
	}
	return devVersion + " (" + short + ")"
}

// vcsStamp takes the VCS revision and "whether the worktree had uncommitted changes at build time" from the Go build info.
// An empty revision means the build info has no VCS record (the caller falls back to devVersion accordingly).
func vcsStamp(info *debug.BuildInfo) (revision string, modified bool) {
	if info == nil {
		return "", false
	}
	for _, s := range info.Settings {
		switch s.Key {
		case "vcs.revision":
			revision = s.Value
		case "vcs.modified":
			modified = s.Value == "true"
		}
	}
	return revision, modified
}

// The image supplies a directory, while an explicit DSN always takes
// precedence. An upgraded volume must not open an empty database.
func configureSQLitePath() error {
	dir := os.Getenv("AIELTS_SQLITE_DIR")
	if dir == "" || os.Getenv("DB_DRIVER") != "sqlite" || os.Getenv("DB_DSN") != "" {
		return nil
	}
	current := filepath.Join(dir, "aielts.db")
	candidates := []string{current}
	if previous := compat.Previous(".db"); previous != "" {
		candidates = append(candidates, filepath.Join(dir, previous))
	}
	for _, name := range candidates {
		_, err := os.Stat(name)
		if err == nil {
			return os.Setenv("DB_DSN", name)
		}
		if !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("check SQLite volume: %w", err)
		}
	}
	// A mounted volume with an unrecognized database must never be silently reset.
	entries, err := os.ReadDir(dir)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("inspect SQLite volume: %w", err)
	}
	for _, entry := range entries {
		if !entry.IsDir() && strings.EqualFold(filepath.Ext(entry.Name()), ".db") {
			return errors.New("existing database in SQLite volume: set DB_DSN explicitly")
		}
	}
	return os.Setenv("DB_DSN", current)
}

func main() {
	if err := run(context.Background(), os.Args[1:]); err != nil {
		slog.Error("fatal", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) == 0 || args[0] == "serve" || args[0] == "schema" {
		if err := configureSQLitePath(); err != nil {
			return err
		}
	}
	if len(args) == 0 {
		// The default subcommand is serve.
		return runServe(ctx)
	}
	switch args[0] {
	case "serve":
		return runServe(ctx)
	case "schema":
		return runSchema(ctx, args[1:])
	case "version":
		fmt.Println(displayVersion())
		return nil
	case "help", "-h", "--help":
		printUsage()
		return nil
	default:
		return fmt.Errorf("unknown subcommand %q: valid values are serve, schema sync, version", args[0])
	}
}

func printUsage() {
	fmt.Fprintln(os.Stderr, "usage: aielts <command>")
	fmt.Fprintln(os.Stderr, "  serve           start the HTTP server (default)")
	fmt.Fprintln(os.Stderr, "  schema sync     run AutoMigrate and the registered destructive migrations")
	fmt.Fprintln(os.Stderr, "  version         print the version string")
}

func newLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
}

// loadConfig reads the environment variables; when the database is available, overrides from the settings table are layered on top (precedence).
func loadConfig(ctx context.Context, db *gorm.DB) (*config.Config, error) {
	cfg, err := config.Load(os.LookupEnv, nil)
	if err != nil {
		return nil, err
	}
	// The settings table may not exist yet (first start, before the migration); then only environment variables are used.
	if db != nil && db.Migrator().HasTable(&store.Setting{}) {
		settings, err := store.LoadSettings(ctx, db)
		if err != nil {
			return nil, err
		}
		cfg, err = config.Load(os.LookupEnv, settings)
		if err != nil {
			return nil, err
		}
	}
	return cfg, nil
}

func runServe(ctx context.Context) error {
	logger := newLogger()
	slog.SetDefault(logger)

	envCfg, err := config.Load(os.LookupEnv, nil)
	if err != nil {
		return err
	}
	db, err := store.Open(envCfg.Get(config.KeyDBDriver).Value, envCfg.Get(config.KeyDBDSN).Value)
	if err != nil {
		return err
	}
	defer closeDatabase(db)
	cfg, err := loadConfig(ctx, db)
	if err != nil {
		return err
	}

	if parseBool(cfg.Get(config.KeyAutoMigrate).Value) {
		applied, err := store.Sync(ctx, db, store.BuiltinMigrations)
		if err != nil {
			return err
		}
		logger.Info("schema synchronized", "migrations_applied", applied)
	}

	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv, err := newWebServer(ctx, cfg, db, logger)
	if err != nil {
		return err
	}
	// Expire old sessions, tokens and invites independently of mail delivery.
	mediaStore, err := media.New(cfg.Get(config.KeyMediaDir).Value, db)
	if err != nil {
		return err
	}
	retentionWorkers, err := retention.New(retention.Deps{
		Sessions:     store.NewSessionStore(db),
		ActionTokens: store.NewActionTokenStore(db),
		Invites:      store.NewInviteStore(db),
		ShareInvites: store.NewDeckShareInviteStore(db),
		Fingerprints: store.NewLoginFingerprintStore(db),
		JobRuns:      jobs.NewStore(db),
		Media:        mediaStore,
		Logger:       logger,
	})
	if err != nil {
		return err
	}
	// Every periodic worker is registered before it starts, so its first round already reaches the admin jobs page
	// and the history; a worker that is not started is not registered, so the page never offers a run nothing would pick up.
	tasks := srv.Tasks()
	for _, w := range []*worker.Lifecycle{retentionWorkers.Records, retentionWorkers.Media} {
		if err := tasks.Add(w); err != nil {
			return err
		}
		w.Start(ctx)
		defer w.Stop()
	}
	// Mail outbox worker: starts with serve and stops gracefully on signal; skipped when not assembled.
	if mb := srv.Mail(); mb != nil {
		if err := tasks.Add(mb.Lifecycle()); err != nil {
			return err
		}
		mb.Start(ctx)
		defer mb.Stop()
	}
	return srv.Run(ctx)
}

// newWebServer assembles the web service from the configuration and injects the auth dependencies into web.Deps.
// runServe and the integration tests share this single assembly path, so test dependencies do not drift from production.
func newWebServer(ctx context.Context, cfg *config.Config, db *gorm.DB, logger *slog.Logger) (*web.Server, error) {
	// Trusted proxy list: parsed and validated at startup, and an invalid entry refuses startup outright.
	// Empty by default = trust no proxy, so ClientIP() falls back to RemoteAddr.
	trustedProxies, err := cfg.TrustedProxies()
	if err != nil {
		return nil, err
	}
	accounts, sessions, users, err := newAuthStack(cfg, db)
	if err != nil {
		return nil, err
	}
	// Audit and login rate limiting are assembled explicitly here; both are stateless/in-memory, so a single instance reuses them directly.
	auditor, err := auth.NewAuditor(store.NewAuditStore(db), nil)
	if err != nil {
		return nil, err
	}
	limiter := auth.NewLoginLimiter(auth.LimiterConfig{})
	// Anonymous endpoint rate limiting: /register and /forgot-password share one
	// fixed-window counter of "5 per 15 minutes per IP and per target email", preventing anonymous mail bombing.
	anonLimiter := auth.NewAnonymousLimiter(auth.DefaultAnonRateLimit, auth.DefaultAnonRateWindow, nil)
	// Media storage: local directory + media metadata table; the directory comes from MEDIA_DIR.
	mediaStore, err := media.New(cfg.Get(config.KeyMediaDir).Value, db)
	if err != nil {
		return nil, err
	}
	// Codec for sensitive settings: the master key comes from ENCRYPTION_KEY, and an invalid format refuses startup outright.
	secrets, err := store.NewSecretCodec(cfg.Get(config.KeyEncryptionKey).Value)
	if err != nil {
		return nil, err
	}
	// Mail outbox: SMTP configuration goes through the settings table (the password reuses the AES-GCM codec above), and the
	// worker is started and gracefully stopped by runServe. With SMTP unconfigured, Enqueue returns ErrNotConfigured.
	mailOutbox := mail.NewOutbox(mail.Deps{DB: db, Secrets: secrets, Logger: logger})
	// TOTP two-factor auth: the secret is stored encrypted with the same AES-GCM codec.
	totpService, err := auth.NewTOTPService(store.NewTOTPStore(db), secrets, "")
	if err != nil {
		return nil, err
	}
	// Geolocation is an optional presentation feature: without a database path it is disabled, and
	// a configured database that cannot be opened is logged and disabled instead of blocking startup.
	var geoLocator web.GeoLocator
	if geoPath := strings.TrimSpace(cfg.Get(config.KeyGeoIPDBPath).Value); geoPath != "" {
		resolver, geoErr := geoip.Open(geoPath, logger)
		if geoErr != nil {
			logger.Error("geoip database unavailable; geolocation disabled", "path", geoPath, "error", geoErr)
		} else {
			geoLocator = resolver
			logger.Info("geoip database loaded", "path", geoPath)
		}
	}
	webSrv, err := web.New(cfg.Get(config.KeyHTTPAddr).Value, web.Deps{
		DB:     db,
		Logger: logger,
		SchemaVersion: func(ctx context.Context) (int, error) {
			return store.CurrentVersion(ctx, db)
		},
		Accounts:     accounts,
		Sessions:     sessions,
		Users:        users,
		UserLocale:   web.SessionUserLocale,
		Invites:      store.NewInviteStore(db),
		Auditor:      auditor,
		LoginLimiter: limiter,
		AnonLimiter:  anonLimiter,
		TOTP:         totpService,
		Media:        mediaStore,
		Secrets:      secrets,
		// Mail outbox: the admin panel reads delivery status from it, and the SMTP settings page and test connection are built on it too.
		Mail: mailOutbox,
		// OIDC: the identity store serves the link list and unlinking; BaseURL builds redirect_uri.
		Identities: store.NewIdentityStore(db),
		BaseURL:    cfg.Get(config.KeyBaseURL).Value,
		// BOOTSTRAP_ADMIN_EMAIL pre-fills the onboarding form.
		BootstrapAdminEmail: cfg.Get(config.KeyBootstrapAdminEmail).Value,
		// TRUSTED_PROXIES decides which proxies may rewrite ClientIP.
		TrustedProxies: trustedProxies,
		GeoIP:          geoLocator,
		// The program version is injected into the SPA entry <head> and displayed by the frontend footer.
		Version: displayVersion(),
		// The periodic workers are registered by runServe as it starts them; the registry records their rounds in the jobs table.
		Tasks: worker.NewRegistry(jobs.RoundRecorder(jobs.NewStore(db), logger)),
	})
	if err != nil {
		return nil, err
	}
	return webSrv, nil
}

// newAuthStack constructs the auth-related stores and services: user/session store, account service, session manager.
//
// Secrets are read centrally by internal/config (SESSION_SECRET supplies session signing; ENCRYPTION_KEY is required and
// validated by config.Load, with no consumer yet in M1; BOOTSTRAP_ADMIN_EMAIL is handed to web.Deps).
// A missing required secret already refuses startup with an English error at config.Load, so it is not re-validated here.
func newAuthStack(cfg *config.Config, db *gorm.DB) (*auth.AccountService, *auth.Manager, *store.UserStore, error) {
	users := store.NewUserStore(db)
	sessions := store.NewSessionStore(db)

	accounts, err := auth.NewAccountService(users, sessions, store.NewAPIKeyStore(db), auth.DefaultPasswordHasher())
	if err != nil {
		return nil, nil, nil, err
	}
	manager, err := auth.NewSessionManager(users, sessions, auth.SessionConfig{
		Secret: []byte(cfg.Get(config.KeySessionSecret).Value),
		// Must be Secure in production; for local http development it is decided by the BASE_URL scheme,
		// otherwise the dev browser/curl would not send the cookie back and the login flow could not be exercised.
		Secure: strings.HasPrefix(cfg.Get(config.KeyBaseURL).Value, "https://"),
	})
	if err != nil {
		return nil, nil, nil, err
	}
	return accounts, manager, users, nil
}

func runSchema(ctx context.Context, args []string) error {
	if len(args) != 1 || args[0] != "sync" {
		return errors.New("usage: aielts schema sync")
	}
	logger := newLogger()
	cfg, err := config.Load(os.LookupEnv, nil)
	if err != nil {
		return err
	}
	db, err := store.Open(cfg.Get(config.KeyDBDriver).Value, cfg.Get(config.KeyDBDSN).Value)
	if err != nil {
		return err
	}
	defer closeDatabase(db)
	applied, err := store.Sync(ctx, db, store.BuiltinMigrations)
	if err != nil {
		return err
	}
	version, err := store.CurrentVersion(ctx, db)
	if err != nil {
		return err
	}
	logger.Info("schema synchronized", "migrations_applied", applied, "schema_version", version)
	return nil
}

// runCheckMigration performs the read-only pre-flight check for the note conversion. It opens the database exactly like
// serve does but runs no migration, so an operator can see the blocking notes before AutoMigrate is allowed to start.
// A blocking note makes the command exit non-zero; a warning keeps the exit status zero.
func parseBool(raw string) bool {
	if raw == "" {
		return false
	}
	if v, err := strconv.ParseBool(raw); err == nil {
		return v
	}
	return false
}

func closeDatabase(db *gorm.DB) {
	if pool, err := db.DB(); err == nil {
		_ = pool.Close()
	}
}
