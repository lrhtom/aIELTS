// Package compat handles explicit upgrades from installations with a different namespace.
package compat

import (
	"os"
	"regexp"
)

var validNamespace = regexp.MustCompile("^[a-z][a-z0-9_-]{0,47}$")

// Previous returns an empty name unless the server operator enabled migration.
// Never search unrelated cookies, browser storage or arbitrary database files.
func Previous(suffix string) string {
	namespace := os.Getenv("AIELTS_PREVIOUS_NAMESPACE")
	if namespace == "aielts" || !validNamespace.MatchString(namespace) {
		return ""
	}
	return namespace + suffix
}
