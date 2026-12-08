package connectors

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/cipi-sh/desktop/daemon/internal/keychain"
)

// A host that answers like bin/cipi-connectors, for one connector.
const fakeHost = `<?php
$ctx = ['servers' => [], 'accounts' => []];
while (($line = fgets(STDIN)) !== false) {
    $r = json_decode($line, true); $p = $r['params'] ?? [];
    $ok = fn ($v) => ['id' => $r['id'], 'result' => $v];
    $err = fn ($m, $k = 'connector') => ['id' => $r['id'], 'error' => ['message' => $m, 'kind' => $k]];
    $a = match ($r['method']) {
        'catalog' => $ok([['key' => 'hackly', 'label' => 'Hackly', 'fields' => [['name' => 'url', 'type' => 'text', 'secret' => false], ['name' => 'token', 'type' => 'password', 'secret' => true]]]]),
        'context' => (function () use (&$ctx, $p, $ok) { $ctx = $p; return $ok(['servers' => count($p['servers']), 'accounts' => count($p['accounts'])]); })(),
        'verify' => ($p['credentials']['token'] ?? '') === 'good' ? $ok('ok · andrea') : $err('Invalid token.'),
        'sections' => $ok([['key' => 'targets', 'label' => 'Targets']]),
        'list' => $ok(['kind' => 'table', 'rows' => [['id' => 't1', 'cells' => ['host' => ['text' => 'shop.example.com']], 'actions' => [], 'row' => ['servers' => $ctx['servers'], 'token' => $p['credentials']['token']]]]]),
        default => $err('Unknown method', 'request'),
    };
    echo json_encode($a), "\n";
}
`

type memState struct{ accounts []Account }

func (m *memState) LoadConnectors() []Account { return append([]Account(nil), m.accounts...) }
func (m *memState) SaveConnectors(a []Account) error {
	m.accounts = append([]Account(nil), a...)
	return nil
}
func (m *memState) ServerTargets() map[string]string {
	return map[string]string{"mozart": "203.0.113.10"}
}

func TestManagerWithAHost(t *testing.T) {
	php, err := exec.LookPath("php")
	if err != nil {
		t.Skip("no php")
	}
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "bin"), 0o755)
	os.MkdirAll(filepath.Join(dir, "vendor"), 0o755)
	os.WriteFile(filepath.Join(dir, "bin", "cipi-connectors"), []byte(fakeHost), 0o755)
	os.WriteFile(filepath.Join(dir, "vendor", "autoload.php"), []byte("<?php\n"), 0o644)

	kc := &keychain.Memory{}
	state := &memState{}
	m := &Manager{Dir: dir, PHP: func() (string, error) { return php, nil }, Keychain: kc, State: state}
	defer m.Close()

	if _, err := m.Save("", "hackly", "Mine", map[string]any{"url": "https://hackly.test", "token": "bad"}); err == nil || err.Error() != "Invalid token." {
		t.Fatalf("a refused token must not be saved: %v", err)
	}
	acc, err := m.Save("", "hackly", "Mine", map[string]any{"url": "https://hackly.test", "token": "good"})
	if err != nil || acc.Status != "ok · andrea" || !acc.Healthy {
		t.Fatalf("save: %+v %v", acc, err)
	}
	if strings.Contains(mustJSON(state.accounts), "good") {
		t.Fatal("a credential reached the file")
	}
	list := m.Accounts()
	if len(list) != 1 || list[0].Values["url"] != "https://hackly.test" || list[0].Values["token"] != nil {
		t.Fatalf("accounts must show non-secret values only: %+v", list)
	}
	// An empty secret keeps the stored one.
	if _, err := m.Save(acc.ID, "", "Renamed", map[string]any{"url": "https://hackly.test", "token": ""}); err != nil {
		t.Fatalf("edit keeping the token: %v", err)
	}
	raw, err := m.Do("list", acc.ID, map[string]any{"section": "targets"})
	if err != nil {
		t.Fatal(err)
	}
	var res struct {
		Rows []struct {
			Row map[string]any `json:"row"`
		} `json:"rows"`
	}
	json.Unmarshal(raw, &res)
	if res.Rows[0].Row["token"] != "good" || res.Rows[0].Row["servers"].(map[string]any)["mozart"] != "203.0.113.10" {
		t.Fatalf("the host gets the credentials and the context: %s", raw)
	}
	if err := m.Remove(acc.ID); err != nil || len(state.accounts) != 0 {
		t.Fatal("remove")
	}
	if _, err := kc.Get(KeychainService, acc.ID); err == nil {
		t.Fatal("credentials left in the Keychain")
	}
}

func mustJSON(v any) string { b, _ := json.Marshal(v); return string(b) }

func TestMissingHost(t *testing.T) {
	m := &Manager{Dir: t.TempDir(), PHP: func() (string, error) { return "php", nil }, Keychain: &keychain.Memory{}, State: &memState{}}
	if _, err := m.Catalog(); err == nil || !strings.Contains(err.Error(), "not part of this build") {
		t.Fatalf("want a clear message, got %v", err)
	}
}
