//go:build darwin

package keychain

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"os/exec"
	"strings"
)

// System is the login Keychain.
type System struct{}

func (System) Get(service, account string) (string, error) {
	cmd := exec.Command("/usr/bin/security", "find-generic-password", "-s", service, "-a", account, "-w")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		if strings.Contains(stderr.String(), "could not be found") {
			return "", ErrNotFound
		}
		return "", fmt.Errorf("reading the Keychain: %s", strings.TrimSpace(stderr.String()))
	}
	return strings.TrimRight(string(out), "\n"), nil
}

func (System) Set(service, account, secret string) error {
	if !safe.MatchString(service) || !safe.MatchString(account) {
		return fmt.Errorf("invalid Keychain name %q/%q", service, account)
	}
	cmd := exec.Command("/usr/bin/security", "-i")
	cmd.Stdin = strings.NewReader(fmt.Sprintf("add-generic-password -U -s %s -a %s -X %s\n", service, account, hex.EncodeToString([]byte(secret))))
	var out bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &out
	if err := cmd.Run(); err != nil || strings.Contains(strings.ToLower(out.String()), "error") {
		return fmt.Errorf("writing to the Keychain: %s", strings.TrimSpace(out.String()))
	}
	return nil
}

func (System) Delete(service, account string) error {
	cmd := exec.Command("/usr/bin/security", "delete-generic-password", "-s", service, "-a", account)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil && !strings.Contains(stderr.String(), "could not be found") {
		return fmt.Errorf("removing from the Keychain: %s", strings.TrimSpace(stderr.String()))
	}
	return nil
}

// Default is the login Keychain.
func Default() Store { return System{} }
