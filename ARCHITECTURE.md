# aIELTS architecture

The maintained application uses React 19 and Go. See [README.md](README.md) for the local launcher.
For available endpoints consult the router in internal/web and the aIELTS contract in tools/aielts/openapi.json.

The code decides. If this file and the code disagree, the code is right and this file is stale:
fix this file in the same change that notices the disagreement.

---

## Naming

Use **aIELTS** for the product, `aielts` for commands, paths and new storage keys,
and `AIELTS_` for product-specific environment variables. The Go module path is
`github.com/lrhtom/aIELTS_backend`. The server command is `./cmd/aielts`.

A validated session can move to `aielts_session` without changing its database ID.
A previous second-factor challenge retains its signed expiration. Browser display
preferences migrate on read. Existing metadata field IDs stay stable, and private
fields stay out of search results and templates. A fresh standalone image creates
`/data/aielts.db`. An explicit `DB_DSN` takes priority over volume discovery.

## 1. Shape of the system

- **Go services.** cmd/aielts runs the application. cmd/aielts-worker can process classroom receipts separately.
  cmd/aielts-migrate handles legacy migration. The web command supports serve, schema sync and version.
  Server dependencies are wired in cmd/aielts/main.go.
- **One single-page frontend.** `frontend/` is a React 19 application built by Vite into
  `frontend/dist`. `frontend/embed.go` embeds that directory into the binary with `go:embed`, and
  `internal/web` serves it. The build output is gitignored, so it must be built before the Go
  build (see `AGENTS.md` section 4).
- **Storage.** aIELTS uses MySQL. The shared store also supports SQLite and PostgreSQL.
  `AutoMigrate` covers additive changes; anything else is an
  explicit versioned migration in `internal/store/migrate.go`.
- **Background work.** Redis limits requests. RabbitMQ carries classroom receipt event IDs.
  The consumer persists a receipt before acknowledging delivery.

## 2. Repository layout

```
aIELTS/
├── AGENTS.md                 # rules for changing the repository
├── ARCHITECTURE.md           # this file: the current structure
├── ROADMAP.md                # task backlog and release ledger
├── CONTRIBUTING.md           # guide for external contributors
├── README.md                 # bilingual project guide
├── cmd/aielts/               # the binary: subcommands and explicit wiring
├── internal/                 # all Go packages
├── frontend/                 # React 19 SPA, its tests, and embed.go
├── tools/aielts/             # local startup, migration and integration utilities
├── Dockerfile, compose.aielts.yaml, compose.aielts.volumes.yaml
└── go.mod                    # Go module definition
```

There is no top-level `test/` directory. Integration tests live beside the code as
`internal/<package>/*_test.go`; frontend tests live in `frontend/src/tests/`.

## 3. Request lifecycle

The [server](internal/web/server.go) registers public routes, account endpoints and protected
application APIs. The browser selects an entry page through [portal routing](frontend/src/lib/auth/portal.ts).
The server resolves the current account from its session. Each operation must check the role
and ownership on the server, including requests from the tutor. Account, CSRF, session and
rate-limit checks live in [auth](internal/auth) and [web middleware](internal/web/middleware.go).

[Study documents](internal/store/study_document.go) use an account and document name as a
composite key. Encrypted values carry that identity and the revision. Creation rejects duplicate
keys. Later updates must match the previous revision. Wallet balances, role changes and classroom
permissions are handled by their own server operations.

[Classroom submissions](internal/store/classroom.go) and [events](internal/store/class_events.go)
use a durable event record. The consumer can run with the server or as a separate worker.
[Task history](internal/jobs) records worker rounds for the administration pages.
[Email](internal/mail) uses a durable outbox. [Retention](internal/retention) applies the
configured cleanup rules.

## 4. Study and assessment

[React routes](frontend/src/lib/router/routes.ts) select the student, teacher and administrator
views. Student navigation and practice state live in [site](frontend/src/lib/site). The
[vocabulary scheduler](frontend/src/lib/site/fsrs.ts) computes local review intervals.
The [examiner](frontend/src/lib/examiner) loads the speaking avatars. The speaking UI uses
browser speech recognition and can use the optional pronunciation assets.

[Four-skill mocks](frontend/src/lib/views/site/pages/MockDoingPage.tsx) render the same
listening, reading, writing and speaking controls as individual practice. The
[exam binding](frontend/src/lib/views/site/pages/mockPractice.ts) maps question IDs to
the current attempt. Mock deadlines, progress, submission and review stay with that
attempt, separate from practice answers and elapsed time.

The [IELTS package](internal/ielts) owns model adapters, question generation, assessment and
embedded [workflow prompts](internal/ielts/skills). Model keys stay server-side.
[The tutor loop](internal/web/tutor_react.go) returns authorized query results to the selected
model. The browser receives progress and answer events. See the
[context and retry policy](docs/aielts-tutor-context.md).

The [study tool registry](internal/web/tutor_database.go) scopes reads and
[changes](internal/web/tutor_mutations.go) to the authenticated account. Each action
in a mixed turn keeps its own permissions. A confirmed change uses a document
revision check and a receipt to prevent reapplying the same edit. The
[conversation summary](internal/ielts/tutor_summary.go) uses excerpts of completed
turns and cannot authorize new actions.

The tutor's `practice.generate_paper` operation and the mock exam page share
[paper generation](internal/ielts/paper_batch.go). One listening section or reading
passage is one model request. The server reserves the budget for missing units,
fetches them concurrently, waits for all responses, then validates and assembles
them in exam order. A paired batch contains four listening sections and three
reading passages. [Workflow receipts](internal/web/workflow_papers.go) retain
validated units for safe retries. The [browser](frontend/src/lib/site/workflowTransport.ts)
recovers an interrupted submission by looking up the existing job for the account
and request slot. Polling resumes by job ID.

[Tutor reservations](internal/web/tutor_budget.go) use the account's rolling
24-hour token and request counters. All missing parts of a batch enter the same
revision-checked write. After reserving input space, the server divides the
remaining output budget equally and caps each request at 100,000 tokens. A
rejected batch writes no reservations. A single settlement replaces estimates
with reported usage and retains reservations for unknown outcomes.

The [listening player](frontend/src/lib/components/site/ListeningPlayer.tsx)
uses recording metadata for cloud audio. Its [browser timeline](frontend/src/lib/site/listeningTime.ts)
estimates the duration before playback and measures complete sentences at
normal speed, excluding pauses. The answer timer runs independently.

## 5. Data compatibility and testing

[Schema synchronization](internal/store/migrate.go) runs versioned repairs in addition to
additive migrations. Older note types, card metadata and preset validation still participate
in stored-data migrations. Preserve the affected models, migration order and locale catalogs
when changing application features. Workstation-only data and credentials stay outside Git.

[Integration checks](.github/workflows/aielts-integration.yml) use dedicated database and
broker services. The concurrent MySQL test races the first write and the next revision of
a private study document. Both rounds must have exactly one successful writer. The Go tests
also verify the decrypted payload matches the winning write.

### aIELTS tutor tasks and practice publications

The authenticated tutor task API accepts a single active study goal per account.
The server polls an indexed SQL queue, claims one checkpoint at a time with a
revision check, and stores encrypted progress and the four most recent prior
tasks. Each call reserves tutor tokens and uses the selected provider. The
worker checks both the originating session and provider before sending a step.
A suspended or failed task needs an explicit resume. An expired in-flight lease
pauses the job to avoid silently repeating a provider charge.

Ordinary generation and assessment can opt into asynchronous execution with
the Prefer header. Their account-scoped encrypted receipts remain available
for up to 24 hours. Practice publications contain only approved question
fields and answer keys. Student responses stay in private study documents.
The queue and publication tables use the existing additive migration path.
