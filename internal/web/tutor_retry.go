package web

import (
	"context"
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
	"net"
	"time"

	"git.nite07.com/nite/engram/internal/ielts"
	"git.nite07.com/nite/engram/internal/store"
	"github.com/go-sql-driver/mysql"
)

const tutorAttemptLimit = ielts.MaxTutorCalls

var (
	errTutorQuota         = errors.New("study allowance exhausted")
	errTutorBusy          = errors.New("reference service busy")
	errTutorInvalidResult = errors.New("invalid result")
)

// Only return fixed, learner-facing reasons. Never expose provider responses,
// SQL, filenames, arguments, credentials or internal operation names.
func tutorReason(err error) (reason string, retry bool) {
	var network net.Error
	var dbErr *mysql.MySQLError
	var status ielts.ProviderStatus
	switch {
	case errors.Is(err, errTutorDenied):
		return "当前账号或模型未获授权，请重新检查选择。", false
	case errors.Is(err, errTutorQuota):
		return "本次可用额度或请求次数不足，请稍后再试。", false
	case errors.Is(err, ielts.ErrTutorBatch):
		return "这组操作无法一起执行。请将查询、学习修改和付费任务分开发送。", false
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
		case 429:
			return "请求过于频繁，请稍后再试。", true
		case 401, 403:
			return "服务授权失败，请检查模型设置。", false
		case 402:
			return "服务余额不足。", false
		default:
			return "服务未返回可用结果。", false
		}
	case errors.Is(err, errTutorBusy):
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
	count    int
	retrying func() bool
	active   func() bool
	wait     func(context.Context, int) error
}

// All operations and retries in one ReAct turn share a single budget.
func (a *tutorAttempts) run(ctx context.Context, execute func() error) error {
	for a.count < tutorAttemptLimit {
		if ctx.Err() != nil || !a.active() {
			return context.Canceled
		}
		a.count++
		err := execute()
		if err == nil {
			return nil
		}
		if _, retry := tutorReason(err); !retry || a.count == tutorAttemptLimit {
			return err
		}
		if a.retrying != nil && !a.retrying() {
			return context.Canceled
		}
		if err := a.wait(ctx, a.count); err != nil {
			return err
		}
	}
	return errTutorQuota
}

func tutorBackoff(ctx context.Context, n int) error {
	delay := 250 * time.Millisecond << min(n-1, 4)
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
	if a.count == 0 {
		return reason
	}
	return fmt.Sprintf("本次操作未完成，已尝试 %d 次。%s", a.count, reason)
}
