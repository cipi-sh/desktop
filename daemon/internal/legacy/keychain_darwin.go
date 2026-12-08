//go:build darwin

package legacy

import (
	"errors"
	"os/exec"
	"strings"
)

// Password reads the safeStorage password of the Electron app from the
// login Keychain. macOS asks the user to allow it, once.
func Password() ([]byte, error) {
	// Electron names the item "<app name> Safe Storage"; the account has been
	// "<app name> Key" and, in older releases, "<app name>".
	for _, account := range []string{"Cipi Key", "Cipi"} {
		out, err := exec.Command("/usr/bin/security", "find-generic-password", "-s", "Cipi Safe Storage", "-a", account, "-w").Output()
		if err == nil {
			return []byte(strings.TrimRight(string(out), "\n")), nil
		}
	}
	return nil, errors.New("the Keychain item of the previous version (Cipi Safe Storage) was not found or not allowed")
}
