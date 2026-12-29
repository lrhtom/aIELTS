package store

// Keep the persisted configuration keys readable by the administration API.
const (
	SettingKeyPackageMaxBytes         = "package_max_bytes"
	EnvPackageMaxBytes                = "PACKAGE_MAX_BYTES"
	SettingKeyPackageMaxEntries       = "package_max_entries"
	EnvPackageMaxEntries              = "PACKAGE_MAX_ENTRIES"
	SettingKeyPackageMaxUnpackedBytes = "package_max_unpacked_bytes"
	EnvPackageMaxUnpackedBytes        = "PACKAGE_MAX_UNPACKED_BYTES"
	// SettingKeyPackageMaxConcurrentImports bounds how many package imports run at the same time in
	// one server process. Every import may spool up to package_max_bytes to a temporary file before
	// it parses the package, so an unbounded number of simultaneous imports can fill the temporary
	// disk even though each one stays within its own cap.
	SettingKeyPackageMaxConcurrentImports = "package_max_concurrent_imports"
	EnvPackageMaxConcurrentImports        = "PACKAGE_MAX_CONCURRENT_IMPORTS"
)

// Defaults of the import caps: 2 GiB accepted package, 100 000 entries, 4 GiB decompressed.
const (
	defaultPackageMaxBytes         = 2 << 30
	defaultPackageMaxEntries       = 100_000
	defaultPackageMaxUnpackedBytes = 4 << 30
)

// DefaultPackageMaxConcurrentImports is the default number of package imports one server process
// runs at once.
const DefaultPackageMaxConcurrentImports = 2

type PackageImportLimits struct {
	MaxPackageBytes  int64
	MaxEntries       int
	MaxUnpackedBytes int64
}

// DefaultPackageImportLimits returns the documented defaults.
func DefaultPackageImportLimits() PackageImportLimits {
	return PackageImportLimits{
		MaxPackageBytes:  defaultPackageMaxBytes,
		MaxEntries:       defaultPackageMaxEntries,
		MaxUnpackedBytes: defaultPackageMaxUnpackedBytes,
	}
}
