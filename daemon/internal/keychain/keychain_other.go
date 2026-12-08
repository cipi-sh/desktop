//go:build !darwin

package keychain

var memory = &Memory{}

// Default is the login Keychain on macOS; elsewhere, a store in memory.
func Default() Store { return memory }
