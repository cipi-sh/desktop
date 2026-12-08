//go:build !darwin

package legacy

import "errors"

// Password is macOS only.
func Password() ([]byte, error) {
	return nil, errors.New("no Keychain here")
}
