package web

import (
	"context"
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
	"net"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/lrhtom/aIELTS_backend/internal/ielts"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

const tutorRetryLimit = 10

var (
	errTutorSync          = errors.New("study result not acknowledged")
	errTutorRate          = errors.New("study request window full")
	errTutorQuota         = errors.New("study allowance exhausted")
	errTutorBusy          = errors.New("reference service busy")
	errTutorInvalidResult = errors.New("invalid result")
)

// A rejected request did not consume the reserved generation budget. Keep
// the request record for rate limits, and never release an unknown delivery.
func settleTutorUsage(settle func(int64), tokens int64, err error) {
	settle(tutorUsage(tokens, err))
}

func tutorUsage(tokens int64, err error) int64 {
	var status ielts.ProviderStatus
	if tokens == 0 && (errors.Is(err, ielts.ErrNotSent) || errors.As(err, &status) && (status == 402 || status == 429 || status == 425 || status == 503)) {
		return 1
	}
	return tokens
}

// Only return fixed, learner-facing reasons. Never expose provider responses,
// SQL, filenames, arguments, credentials or internal operation names.
func tutorReason(err error) (reason string, retry bool) {
	var network net.Error
	var dbErr *mysql.MySQLError
	var status ielts.ProviderStatus
	switch {
	case errors.Is(err, context.Canceled):
		return "操作已停止。", false
	case errors.Is(err, errTutorSync):
		return "生成结果尚未确认同步，请先查看学习记录。", false
	case errors.Is(err, errTutorDenied):
		return "当前账号或模型未获授权，请重新检查选择。", false
	case errors.Is(err, errTutorQuota), errors.Is(err, errTutorRequests), errors.Is(err, errTutorRate):
		return "本次可用额度或请求次数不足，请稍后再试。", false
	case errors.Is(err, ielts.ErrTutorBatch):
		return "部分步骤的内容重复或格式无效，本批次未执行。", true
	case errors.Is(err, ielts.ErrPaperFormat), errors.Is(err, ielts.ErrTutorResponse), errors.Is(err, errTutorInvalidResult):
		return "返回内容无法验证，请检查材料后重试。", true
	case errors.Is(err, ielts.ErrInput):
		return "材料不完整或格式不正确，请检查后重新提交。", false
	case errors.Is(err, ielts.ErrUnavailable):
		return "所选模型不可用，请更换模型。", false
	case errors.Is(err, ielts.ErrNotSent):
		return "暂时无法连接服务。", true
	case errors.Is(err, ielts.ErrUnknownDelivery):
		return "无法确认处理结果，为避免重复计费已停止。", false
	case errors.As(err, &status):
		switch status {
		case 408, 425:
			return "服务暂时未能处理请求。", true
		case 429:
			return "请求过于频繁，请稍后再试。", true
		case 401, 403:
			return "服务授权失败，请检查模型设置。", false
		case 402:
			return "服务余额不足。", false
		default:
			return "服务未返回可用结果。", status >= 500 && status < 600
		}
	case errors.Is(err, errTutorBusy), errors.Is(err, errTutorAccounting):
		return "资料服务暂时繁忙。", true
	case errors.Is(err, context.DeadlineExceeded):
		return "请求超时。", true
	case errors.Is(err, driver.ErrBadConn), errors.Is(err, store.ErrVersionConflict),
		errors.Is(err, io.ErrUnexpectedEOF), errors.As(err, &network),
		errors.As(err, &dbErr) && (dbErr.Number == 1205 || dbErr.Number == 1213):
		return "连接中断或数据正在更新。", true
	default:
		return "返回内容无法验证，请检查材料后重试。", false
	}
}

type tutorAttempts struct {
	count    int // Distinct tool operations in this turn, excluding retries.
	tries    int // Attempts for the current operation, including its first try.
	retrying func(int) bool
	active   func() bool
	wait     func(context.Context, int) error
}

func (a *tutorAttempts) run(ctx context.Context, execute func() error) error {
	if a.count >= ielts.MaxTutorCalls {
		a.tries = 0
		return errTutorQuota
	}
	a.count++
	return a.retry(ctx, execute)
}

// Only the current decision or authorized operation is replayed. Observations
// and previously completed work remain outside the retry boundary.
func (a *tutorAttempts) retry(ctx context.Context, execute func() error) error {
	a.tries = 0
	wait := a.wait
	if wait == nil {
		wait = tutorBackoff
	}
	for {
		if ctx.Err() != nil || !a.active() {
			return context.Canceled
		}
		a.tries++
		err := execute()
		if err == nil {
			return nil
		}
		if _, retry := tutorReason(err); !retry || a.tries > tutorRetryLimit {
			return err
		}
		if ctx.Err() != nil || !a.active() || (a.retrying != nil && !a.retrying(a.tries)) {
			return context.Canceled
		}
		if err := wait(ctx, a.tries); err != nil {
			return err
		}
	}
}

func tutorRetryDelay(n int) time.Duration {
	return 250 * time.Millisecond << min(n-1, 4)
}

func tutorBackoff(ctx context.Context, n int) error {
	delay := tutorRetryDelay(n)
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func (a tutorAttempts) message(err error) string {
	reason, _ := tutorReason(err)
	if a.tries <= 1 {
		return reason
	}
	return fmt.Sprintf("本步已重试 %d 次，仍未完成。%s", a.tries-1, reason)
}
