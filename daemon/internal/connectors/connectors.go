// Package connectors gives Cipi Desktop the infrastructure connectors of
// cipi/gui (Cloudflare, Hetzner, AWS, Johnny, Hackly, Boogle…): the very same
// PHP definitions (cipi/connectors), run by bin/cipi-connectors on the PHP of
// the local environment, one JSON request a line.
//
// Accounts are kept like servers: what they are in cipi-desktop.json, their
// credentials in the Keychain (service sh.cipi.desktop.connector, account =
// the account's id), sent to the host with each request and kept by it
// nowhere.
package connectors

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/cipi-sh/desktop/daemon/internal/keychain"
)

// KeychainService holds the credentials of every account.
const KeychainService = "sh.cipi.desktop.connector"

// Account is a connector account as kept on disk and shown to the interface.
type Account struct {
	ID        string `json:"id"`
	Connector string `json:"connector"`
	Name      string `json:"name"`
	Status    string `json:"status"`
	Healthy   bool   `json:"healthy"`
	CheckedAt string `json:"checked_at,omitempty"`
	// Values are the credentials that are not secret, for the edit form.
	Values map[string]any `json:"values,omitempty"`
}

// State persists the accounts (in cipi-desktop.json).
type State interface {
	LoadConnectors() []Account
	SaveConnectors([]Account) error
	// Servers are name => ip, for DNS records that point at a server by name.
	ServerTargets() map[string]string
}

// Manager runs the host and keeps the accounts.
type Manager struct {
	// Dir is the cipi/connectors package (bin/cipi-connectors and vendor/).
	Dir string
	// PHP finds (or installs) the PHP that runs the host.
	PHP      func() (string, error)
	Keychain keychain.Store
	State    State

	mu      sync.Mutex
	proc    *exec.Cmd
	stdin   io.WriteCloser
	stdout  *bufio.Reader
	seq     int
	catalog []map[string]any
	dirty   bool // the context must be sent again
}

// Error is an answer of the host that is not a result.
type Error struct {
	Message string `json:"message"`
	Kind    string `json:"kind"`
}

func (e *Error) Error() string { return e.Message }

// Available says what is missing to run the connectors, or "".
func (m *Manager) Available() string {
	if m.Dir == "" {
		return "The connectors are not part of this build of Cipi."
	}
	if _, err := os.Stat(filepath.Join(m.Dir, "bin", "cipi-connectors")); err != nil {
		return "The connectors are not part of this build of Cipi."
	}
	if _, err := os.Stat(filepath.Join(m.Dir, "vendor", "autoload.php")); err != nil {
		return "The connectors' dependencies are missing (vendor/): reinstall Cipi."
	}
	return ""
}

func (m *Manager) start() error {
	if m.proc != nil {
		return nil
	}
	if msg := m.Available(); msg != "" {
		return &Error{Message: msg, Kind: "request"}
	}
	php, err := m.PHP()
	if err != nil {
		return &Error{Message: err.Error(), Kind: "request"}
	}
	cmd := exec.Command(php, "-d", "memory_limit=512M", filepath.Join(m.Dir, "bin", "cipi-connectors"))
	cmd.Dir = m.Dir
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("starting the connectors: %w", err)
	}
	m.proc, m.stdin, m.stdout = cmd, stdin, bufio.NewReaderSize(stdout, 1<<20)
	m.dirty = true
	go func(c *exec.Cmd) { _ = c.Wait() }(cmd)
	return nil
}

func (m *Manager) stop() {
	if m.proc != nil {
		_ = m.stdin.Close()
		if m.proc.Process != nil {
			_ = m.proc.Process.Kill()
		}
	}
	m.proc, m.stdin, m.stdout = nil, nil, nil
}

// Close stops the host.
func (m *Manager) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.stop()
}

// call sends one request; the caller holds the lock.
func (m *Manager) call(method string, params map[string]any) (json.RawMessage, error) {
	for attempt := 0; attempt < 2; attempt++ {
		if err := m.start(); err != nil {
			return nil, err
		}
		if m.dirty && method != "context" {
			m.dirty = false
			if _, err := m.callOnce("context", m.contextParams()); err != nil {
				m.dirty = true
			}
		}
		res, err := m.callOnce(method, params)
		var hostErr *Error
		if err == nil || errors.As(err, &hostErr) {
			return res, err
		}
		// The host died or answered garbage: start it again, once.
		m.stop()
	}
	return nil, &Error{Message: "The connectors stopped answering.", Kind: "unexpected"}
}

func (m *Manager) callOnce(method string, params map[string]any) (json.RawMessage, error) {
	m.seq++
	req, err := json.Marshal(map[string]any{"id": m.seq, "method": method, "params": params})
	if err != nil {
		return nil, err
	}
	if _, err := m.stdin.Write(append(req, '\n')); err != nil {
		return nil, err
	}
	type answer struct {
		ID     int             `json:"id"`
		Result json.RawMessage `json:"result"`
		Error  *Error          `json:"error"`
	}
	done := make(chan struct{})
	var line []byte
	var readErr error
	go func() {
		line, readErr = m.stdout.ReadBytes('\n')
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(3 * time.Minute):
		return nil, errors.New("the connectors did not answer in time")
	}
	if readErr != nil {
		return nil, readErr
	}
	var a answer
	if err := json.Unmarshal(line, &a); err != nil {
		return nil, err
	}
	if a.Error != nil {
		return nil, a.Error
	}
	return a.Result, nil
}

// contextParams are the app's servers and every account's credentials.
func (m *Manager) contextParams() map[string]any {
	accounts := map[string][]map[string]any{}
	for _, a := range m.State.LoadConnectors() {
		if creds, err := m.credentials(a.ID); err == nil {
			accounts[a.Connector] = append(accounts[a.Connector], creds)
		}
	}
	return map[string]any{"servers": m.State.ServerTargets(), "accounts": accounts}
}

// Refresh sends the context again before the next call: a server or an
// account changed.
func (m *Manager) Refresh() {
	m.mu.Lock()
	m.dirty = true
	m.mu.Unlock()
}

func (m *Manager) credentials(id string) (map[string]any, error) {
	raw, err := m.Keychain.Get(KeychainService, id)
	if err != nil {
		return nil, err
	}
	var creds map[string]any
	if err := json.Unmarshal([]byte(raw), &creds); err != nil {
		return nil, err
	}
	return creds, nil
}

// Catalog lists every connector, with how many accounts it has.
func (m *Manager) Catalog() ([]map[string]any, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.catalog == nil {
		raw, err := m.call("catalog", map[string]any{})
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &m.catalog); err != nil {
			return nil, err
		}
	}
	counts := map[string]int{}
	for _, a := range m.State.LoadConnectors() {
		counts[a.Connector]++
	}
	out := make([]map[string]any, 0, len(m.catalog))
	for _, c := range m.catalog {
		cp := map[string]any{}
		for k, v := range c {
			cp[k] = v
		}
		key, _ := c["key"].(string)
		cp["accounts"] = counts[key]
		out = append(out, cp)
	}
	return out, nil
}

// secretFields are the fields of a connector that are never sent back.
func (m *Manager) secretFields(connector string) map[string]bool {
	out := map[string]bool{}
	for _, c := range m.catalog {
		if c["key"] != connector {
			continue
		}
		fields, _ := c["fields"].([]any)
		for _, f := range fields {
			fm, _ := f.(map[string]any)
			name, _ := fm["name"].(string)
			if secret, _ := fm["secret"].(bool); secret || fm["type"] == "password" {
				out[name] = true
			}
		}
	}
	return out
}

// Accounts lists the accounts, with the values of their fields that are not secret.
func (m *Manager) Accounts() []Account {
	if _, err := m.Catalog(); err != nil {
		// Without the host, the accounts are still listed.
	}
	accounts := m.State.LoadConnectors()
	m.mu.Lock()
	defer m.mu.Unlock()
	for i, a := range accounts {
		secret := m.secretFields(a.Connector)
		values := map[string]any{}
		if creds, err := m.credentials(a.ID); err == nil {
			for k, v := range creds {
				if !secret[k] {
					values[k] = v
				}
			}
		}
		accounts[i].Values = values
	}
	sort.SliceStable(accounts, func(i, j int) bool {
		if accounts[i].Connector != accounts[j].Connector {
			return accounts[i].Connector < accounts[j].Connector
		}
		return strings.ToLower(accounts[i].Name) < strings.ToLower(accounts[j].Name)
	})
	return accounts
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Save adds or updates an account. Credentials are checked with the provider
// first; a secret left empty keeps the stored one.
func (m *Manager) Save(id, connector, name string, input map[string]any) (*Account, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, &Error{Message: "The name is required.", Kind: "request"}
	}
	if _, err := m.Catalog(); err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	accounts := m.State.LoadConnectors()
	var existing *Account
	for i := range accounts {
		if accounts[i].ID == id && id != "" {
			existing = &accounts[i]
			connector = existing.Connector
		}
	}
	creds := map[string]any{}
	if existing != nil {
		if stored, err := m.credentials(existing.ID); err == nil {
			creds = stored
		}
	}
	secret := m.secretFields(connector)
	for k, v := range input {
		if s, ok := v.(string); ok && s == "" && secret[k] && existing != nil {
			continue // an empty secret keeps the stored one
		}
		creds[k] = v
	}

	raw, err := m.call("verify", map[string]any{"connector": connector, "credentials": creds})
	if err != nil {
		return nil, err
	}
	var status string
	_ = json.Unmarshal(raw, &status)

	acc := Account{ID: newID(), Connector: connector, Name: name}
	if existing != nil {
		acc = *existing
		acc.Name = name
	}
	acc.Status, acc.Healthy, acc.CheckedAt = status, true, time.Now().UTC().Format(time.RFC3339)
	data, _ := json.Marshal(creds)
	if err := m.Keychain.Set(KeychainService, acc.ID, string(data)); err != nil {
		return nil, err
	}
	replaced := false
	for i := range accounts {
		if accounts[i].ID == acc.ID {
			accounts[i] = acc
			replaced = true
		}
	}
	if !replaced {
		accounts = append(accounts, acc)
	}
	if err := m.State.SaveConnectors(accounts); err != nil {
		return nil, err
	}
	m.dirty = true
	return &acc, nil
}

// Verify checks an account again.
func (m *Manager) Verify(id string) (*Account, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	accounts := m.State.LoadConnectors()
	for i := range accounts {
		if accounts[i].ID != id {
			continue
		}
		creds, err := m.credentials(id)
		if err != nil {
			accounts[i].Status, accounts[i].Healthy = "The credentials are no longer in the Keychain — edit the account.", false
		} else if raw, err := m.call("verify", map[string]any{"connector": accounts[i].Connector, "credentials": creds}); err != nil {
			accounts[i].Status, accounts[i].Healthy = err.Error(), false
		} else {
			var status string
			_ = json.Unmarshal(raw, &status)
			accounts[i].Status, accounts[i].Healthy = status, true
		}
		accounts[i].CheckedAt = time.Now().UTC().Format(time.RFC3339)
		_ = m.State.SaveConnectors(accounts)
		acc := accounts[i]
		return &acc, nil
	}
	return nil, &Error{Message: "No such account.", Kind: "request"}
}

// Remove deletes an account and its credentials.
func (m *Manager) Remove(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	accounts := m.State.LoadConnectors()
	kept := accounts[:0]
	for _, a := range accounts {
		if a.ID != id {
			kept = append(kept, a)
		}
	}
	if err := m.State.SaveConnectors(kept); err != nil {
		return err
	}
	_ = m.Keychain.Delete(KeychainService, id)
	m.dirty = true
	return nil
}

// Sections are the tabs of a connector's page.
func (m *Manager) Sections(connector string) (json.RawMessage, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.call("sections", map[string]any{"connector": connector})
}

// Do runs list, options, run or poll for an account.
func (m *Manager) Do(method, accountID string, params map[string]any) (json.RawMessage, error) {
	switch method {
	case "list", "options", "run", "poll":
	default:
		return nil, &Error{Message: "Unknown method " + method, Kind: "request"}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	var connector string
	for _, a := range m.State.LoadConnectors() {
		if a.ID == accountID {
			connector = a.Connector
		}
	}
	if connector == "" {
		return nil, &Error{Message: "No such account.", Kind: "request"}
	}
	creds, err := m.credentials(accountID)
	if err != nil {
		return nil, &Error{Message: "The credentials of this account are not in the Keychain — edit the account.", Kind: "request"}
	}
	p := map[string]any{}
	for k, v := range params {
		p[k] = v
	}
	p["connector"], p["credentials"] = connector, creds
	res, err := m.call(method, p)
	if method == "run" && err == nil {
		m.dirty = true // a run may add a Cloudflare zone, a server…
	}
	return res, err
}
