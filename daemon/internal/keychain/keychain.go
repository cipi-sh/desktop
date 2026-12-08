// Package keychain keeps secrets of Cipi Desktop in the login Keychain, one
// generic password per (service, account), through /usr/bin/security —
// secrets on standard input only, never on a command line. Elsewhere (tests,
// the browser preview) it is a map in memory.
package keychain

import (
	"errors"
	"regexp"
	"sync"
)

// Store reads and writes secrets.
type Store interface {
	Get(service, account string) (string, error)
	Set(service, account, secret string) error
	Delete(service, account string) error
}

// ErrNotFound is a missing item.
var ErrNotFound = errors.New("not in the Keychain")

var safe = regexp.MustCompile(`^[a-zA-Z0-9._-]+$`)

// Memory is a Store in memory.
type Memory struct {
	mu sync.Mutex
	m  map[string]string
}

func (m *Memory) key(s, a string) string { return s + "\x00" + a }

func (m *Memory) Get(s, a string) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if v, ok := m.m[m.key(s, a)]; ok {
		return v, nil
	}
	return "", ErrNotFound
}

func (m *Memory) Set(s, a, v string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.m == nil {
		m.m = map[string]string{}
	}
	m.m[m.key(s, a)] = v
	return nil
}

func (m *Memory) Delete(s, a string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.m, m.key(s, a))
	return nil
}
