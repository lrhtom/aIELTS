package store

import (
	"fmt"
	"unicode/utf8"
)

// textFieldErrors validates one text field's length, control characters and UTF-8 validity.
func textFieldErrors(field, value string, maxChars int) []string {
	if !utf8.ValidString(value) {
		// Under invalid UTF-8 a rune count is meaningless, so only this one entry is reported.
		return []string{field + ": invalid UTF-8"}
	}
	var entries []string
	if n := utf8.RuneCountInString(value); n > maxChars {
		entries = append(entries, fmt.Sprintf("%s: exceeds %d characters (got %d)", field, maxChars, n))
	}
	if r, ok := firstControlRune(value); ok {
		entries = append(entries, fmt.Sprintf("%s: contains a control character U+%04X", field, r))
	}
	return entries
}

// firstControlRune returns the first C0 control character (U+0000–U+001F) in the value.
func firstControlRune(s string) (rune, bool) {
	for _, r := range s {
		if r <= 0x1f {
			return r, true
		}
	}
	return 0, false
}
