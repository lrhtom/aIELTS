// Package api contains the shared JSON error vocabulary.
package api

import (
	"context"
	"github.com/gin-gonic/gin"
	"github.com/lrhtom/aIELTS_backend/internal/store"
)

const (
	CodeConflict             = "conflict"
	CodeForbidden            = "forbidden"
	CodeInternal             = "internal_error"
	CodeInvalidCredentials   = "invalid_credentials"
	CodeInvalidRequest       = "invalid_request"
	CodeNotFound             = "not_found"
	CodeRateLimited          = "rate_limited"
	CodeRequestTooLarge      = "request_too_large"
	CodeTOTPChallengeExpired = "totp_challenge_expired"
	CodeTOTPInvalid          = "totp_invalid"
	CodeUnauthorized         = "unauthorized"
	CodeUserDisabled         = "user_disabled"
)

var errorMessages = map[string]string{
	CodeConflict:             "The request conflicts with the current state.",
	CodeForbidden:            "You do not have access to this resource.",
	CodeInternal:             "An internal error occurred.",
	CodeInvalidCredentials:   "Invalid username or password.",
	CodeInvalidRequest:       "The request is invalid.",
	CodeNotFound:             "The requested resource was not found.",
	CodeRateLimited:          "Rate limit exceeded. Try again later.",
	CodeRequestTooLarge:      "The request body is too large.",
	CodeTOTPChallengeExpired: "The two-factor challenge has expired. Sign in again.",
	CodeTOTPInvalid:          "The two-factor code is not valid.",
	CodeUnauthorized:         "Authentication is required.",
	CodeUserDisabled:         "This account has been disabled.",
}

func ErrorMessage(_ context.Context, code string) string {
	if msg := errorMessages[code]; msg != "" {
		return msg
	}
	return code
}

// Retain the session-only guard if middleware attaches an API credential.
func CurrentAPIKey(c *gin.Context) (*store.APIKey, bool) {
	v, _ := c.Get("api.api_key")
	key, ok := v.(*store.APIKey)
	return key, ok
}
