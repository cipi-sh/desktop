package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"github.com/cipi-sh/desktop/daemon/internal/connectors"
	"github.com/cipi-sh/desktop/daemon/internal/keychain"
	"github.com/cipi-sh/desktop/daemon/internal/service"
	"github.com/cipi-sh/desktop/daemon/internal/store"
)

// connectorState keeps the accounts in cipi-desktop.json ("connectors").
type connectorState struct{ st *store.Store }

func (c connectorState) LoadConnectors() []connectors.Account {
	var accounts []connectors.Account
	_ = c.st.Section("connectors", &accounts)
	return accounts
}

func (c connectorState) SaveConnectors(a []connectors.Account) error {
	for i := range a {
		a[i].Values = nil // never on disk
	}
	return c.st.SaveSection("connectors", a)
}

func (c connectorState) ServerTargets() map[string]string { return c.st.ServerTargets() }

// resourcesDir is the app's Contents/Resources, next to Contents/MacOS/cipid.
func resourcesDir() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	exe, _ = filepath.EvalSymlinks(exe)
	return filepath.Join(filepath.Dir(exe), "..", "Resources")
}

func connectorsDir() string {
	if d := os.Getenv("CIPI_CONNECTORS_DIR"); d != "" {
		return d
	}
	return filepath.Join(resourcesDir(), "connectors")
}

func newConnectors(st *store.Store, kc keychain.Store, php func() (string, error)) *connectors.Manager {
	return &connectors.Manager{Dir: connectorsDir(), PHP: php, Keychain: kc, State: connectorState{st}}
}

// connectorHandlers are the channels of the Integrations and Infrastructure pages.
func connectorHandlers(m *connectors.Manager) map[string]service.Handler {
	str := func(a map[string]any, k string) string { s, _ := a[k].(string); return s }
	obj := func(a map[string]any, k string) map[string]any { o, _ := a[k].(map[string]any); return o }
	// Errors of the host travel as {ok: false, error: {message, kind}}, like api:call.
	wrap := func(v any, err error) (any, error) {
		if err != nil {
			var e *connectors.Error
			if errors.As(err, &e) {
				return map[string]any{"ok": false, "error": e}, nil
			}
			return map[string]any{"ok": false, "error": map[string]any{"message": err.Error(), "kind": "unexpected"}}, nil
		}
		if raw, ok := v.(json.RawMessage); ok {
			var decoded any
			_ = json.Unmarshal(raw, &decoded)
			v = decoded
		}
		return map[string]any{"ok": true, "result": v}, nil
	}
	return map[string]service.Handler{
		"connectors:status":   func(map[string]any) (any, error) { return map[string]any{"missing": m.Available()}, nil },
		"connectors:catalog":  func(map[string]any) (any, error) { return wrap(m.Catalog()) },
		"connectors:accounts": func(map[string]any) (any, error) { return m.Accounts(), nil },
		"connectors:save": func(a map[string]any) (any, error) {
			return wrap(m.Save(str(a, "id"), str(a, "connector"), str(a, "name"), obj(a, "credentials")))
		},
		"connectors:verify": func(a map[string]any) (any, error) { return wrap(m.Verify(str(a, "id"))) },
		"connectors:remove": func(a map[string]any) (any, error) { return wrap(nil, m.Remove(str(a, "id"))) },
		"connectors:sections": func(a map[string]any) (any, error) {
			return wrap(m.Sections(str(a, "connector")))
		},
		"connectors:call": func(a map[string]any) (any, error) {
			return wrap(m.Do(str(a, "method"), str(a, "account"), obj(a, "params")))
		},
	}
}
