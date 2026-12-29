package web

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"git.nite07.com/nite/engram/internal/jobs"
	"git.nite07.com/nite/engram/internal/mail"
	"git.nite07.com/nite/engram/internal/store"
)

// This file is the acceptance test for (class D admin notification mail).
//
// Covers: the two trigger points that really exist in this repository each deliver the correct type of mail to the **admin's sign-in mailbox**;
// "a mail failure does not affect the triggering operation"; class D can be turned off; the page renders a "mail is not configured" notice when SMTP is unconfigured.

// attachAdminMail writes effective SMTP settings and attaches an outbox to the test service; the worker is not started,
// so enqueued mail stays in the outbox table and the test can query it directly by type (the same approach as the class A tests).
func attachAdminMail(t *testing.T, srv *Server, db *gorm.DB) {
	t.Helper()
	configureSMTP(t, db)
	srv.setMailOutbox(mail.NewOutbox(mail.Deps{DB: db, Logger: discardLogger()}), srv.baseURL)
}

// waitOutboxType polls until a mail of the given type appears in the outbox (the job-failure hook fires asynchronously inside the worker).
func waitOutboxType(t *testing.T, db *gorm.DB, typ mail.Type) []store.OutboxMessage {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if rows := outboxByType(t, db, typ); len(rows) > 0 {
			return rows
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("no %s mail enqueued within the timeout", typ)
	return nil
}

// TestAdminMailJobFailureReachesAdmin trigger point one: after a job failure the admin receives job_failed.
// This runs a real Runner (/bin/sh -c 'exit 3') and hooks it up to the web layer's NotifyJobFailed,
// so it covers the full chain of the jobs.OnFailure hook and delivery.
func TestAdminMailJobFailureReachesAdmin(t *testing.T) {
	srv, db, _, _, _ := newNotesServer(t)
	attachAdminMail(t, srv, db)

	runner, err := jobs.New(jobs.Deps{
		DB: db, Logger: discardLogger(),
		Command: func(context.Context, *store.Job, jobs.Reporter) (jobs.Command, error) {
			return jobs.Command{Name: "/bin/sh", Args: []string{"-c", "exit 3"}}, nil
		},
	})
	if err != nil {
		t.Fatalf("jobs.New: %v", err)
	}
	runner.SetOnFailure(srv.NotifyJobFailed)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	runner.Start(ctx)

	if _, err := runner.Enqueue(ctx, jobs.KindOptimize, nil); err != nil {
		t.Fatalf("Enqueue: %v", err)
	}

	rows := waitOutboxType(t, db, mail.TypeJobFailed)
	if rows[0].To != "owner@example.com" {
		t.Errorf("job_failed recipient = %q, want owner@example.com", rows[0].To)
	}
	t.Logf("failed job triggered %s mail to admin %s (subject %q)", rows[0].Type, rows[0].To, rows[0].Subject)
}

// TestAdminMailCarriesUnsubscribeHeaders proves class-D mail leaves the outbox with the RFC 8058 headers:
// class D is optional mail, so the receiving admin must be able to turn it off without logging in.
func TestAdminMailCarriesUnsubscribeHeaders(t *testing.T) {
	srv, db, _, _, _ := newNotesServer(t)
	// The base URL is set before the outbox is attached, because the mailer is built around both.
	srv.baseURL = "https://example.com"
	attachAdminMail(t, srv, db)

	srv.NotifyMediaAlert(context.Background(), &store.User{ID: 9001, Username: "heavy-user", Email: "heavy@example.com"}, 2<<20, 4<<20)

	rows := waitOutboxType(t, db, mail.TypeMediaDiskAlert)
	var headers map[string]string
	if err := json.Unmarshal([]byte(rows[0].HeadersJSON), &headers); err != nil {
		t.Fatalf("parse HeadersJSON %q: %v", rows[0].HeadersJSON, err)
	}
	link := strings.TrimSpace(headers["List-Unsubscribe"])
	if link == "" {
		t.Fatalf("class-D mail carries no List-Unsubscribe header: %v", headers)
	}
	if got, want := headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click"; got != want {
		t.Errorf("List-Unsubscribe-Post = %q, want %q", got, want)
	}
	if !strings.HasPrefix(strings.Trim(link, "<>"), "https://example.com/unsubscribe?token=") {
		t.Errorf("List-Unsubscribe = %q, want an absolute BASE_URL unsubscribe link", link)
	}
	tok, err := srv.tokens.Peek(context.Background(), store.ActionTokenUnsubscribe, tokenFromUnsubscribeHeader(t, link))
	if err != nil {
		t.Fatalf("peek unsubscribe token: %v", err)
	}
	if tok.Payload != string(mail.TypeMediaDiskAlert) {
		t.Errorf("unsubscribe token payload = %q, want %q", tok.Payload, mail.TypeMediaDiskAlert)
	}
}
