//go:build !darwin

package local

import pl "github.com/cipi-sh/cli/pkg/local"

// MacPlatform does nothing outside macOS (tests, the browser preview).
type MacPlatform struct{}

func (MacPlatform) Setup(string, string, string) error { return nil }
func (MacPlatform) Checks(string, string, string) (pl.Check, pl.Check, pl.Check) {
	off := pl.Check{OK: false, Detail: "macOS only"}
	return off, off, off
}
func (MacPlatform) Mount(string) error { return nil }
