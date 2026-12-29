package web

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/lrhtom/aIELTS_backend/internal/store"
)

// A short, renewable lease serializes one account/thread across sockets and
// replicas. The revision prevents a stale worker from releasing a newer claim.
const tutorThreadLease = 90 * time.Second

var errTutorThreadBusy = errors.New("tutor conversation already in progress")

func (s *Server) holdTutorThread(ctx context.Context, uid uint64, thread string, cancel context.CancelFunc) (func(), error) {
	doc, err := store.LoadStudy(ctx, s.db, s.secrets, uid, "tutor-turn:"+thread)
	if err != nil {
		return nil, err
	}
	var until int64
	if doc.Revision > 0 && (json.Unmarshal(doc.Data, &until) != nil || until > time.Now().UnixMilli()) {
		return nil, errTutorThreadBusy
	}
	renew := func() error {
		doc.Data, _ = json.Marshal(time.Now().Add(tutorThreadLease).UnixMilli())
		update, stop := context.WithTimeout(ctx, 5*time.Second)
		defer stop()
		if e := store.SaveStudy(update, s.db, s.secrets, doc); e != nil {
			return e
		}
		doc.Revision++
		return nil
	}
	if err = renew(); err != nil {
		if errors.Is(err, store.ErrVersionConflict) {
			return nil, errTutorThreadBusy
		}
		return nil, err
	}
	stop := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		tick := time.NewTicker(tutorThreadLease / 3)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-stop:
				return
			case <-tick.C:
				if renew() != nil {
					cancel()
					return
				}
			}
		}
	}()
	release := sync.OnceFunc(func() {
		close(stop)
		<-done
		cleanup, end := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer end()
		if e := s.db.WithContext(cleanup).Where("user_id = ? AND name = ? AND revision = ?", uid, doc.Name, doc.Revision).Delete(&store.StudyDocument{}).Error; e != nil {
			s.logger.Warn("tutor lease cleanup unavailable")
		}
	})
	return release, nil
}

func (s *Server) checkTutorThread(ctx context.Context, uid uint64, thread string, revision uint64) error {
	box, err := store.ReadTutorMailbox(ctx, s.db, s.secrets, uid)
	if err != nil {
		return err
	}
	if task := box.Current; task != nil && task.Thread == thread {
		switch task.Status {
		case "queued", "running", "paused":
			return errTutorThreadBusy
		}
	}
	// A second tab might have completed a turn between resume and start.
	var latest uint64
	err = s.db.WithContext(ctx).Model(&store.StudyDocument{}).Where("user_id = ? AND name = ?", uid, "tutor:"+thread).Pluck("revision", &latest).Error
	if err != nil {
		return err
	}
	if latest != revision {
		return errTutorThreadBusy
	}
	return nil
}
