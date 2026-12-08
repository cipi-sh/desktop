// Package vault keeps Cipi Desktop's tokens as cipi-cli profiles: the token
// in the macOS Keychain (service sh.cipi.cli), the endpoint in
// ~/.cipi/config.json. A server added in the app is a profile of cipi-cli,
// with the same name.
package vault

import (
	"fmt"

	"github.com/cipi-sh/cli/pkg/config"
)

// Profiles is the Vault of the app.
type Profiles struct{}

// Save makes name a profile of endpoint with token. A profile of the same
// name that points at another server is not overwritten.
func (Profiles) Save(name, endpoint, token string) error {
	if existing, err := config.GetProfile(name); err == nil && existing.Endpoint != "" && existing.Endpoint != endpoint {
		return fmt.Errorf("cipi-cli already has a profile %q for %s — choose another name, or remove it with 'cipi-cli profiles delete %s'", name, existing.Endpoint, name)
	}
	return config.SaveProfile(name, &config.Profile{Endpoint: endpoint, Token: token})
}

// Token reads a profile's token, from the Keychain or the file.
func (Profiles) Token(name string) (string, error) {
	p, err := config.GetProfile(name)
	if err != nil {
		return "", err
	}
	return p.Token, nil
}

// Delete removes the profile and its Keychain item.
func (Profiles) Delete(name string) error {
	if !config.ProfileExists(name) {
		return config.ForgetToken(name)
	}
	return config.DeleteProfile(name)
}
