package service

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/cipi-sh/desktop/daemon/internal/legacy"
	"github.com/cipi-sh/desktop/daemon/internal/store"
)

type memVault struct {
	mu sync.Mutex
	m  map[string]string
}

func (v *memVault) Save(n, _, t string) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.m[n] = t
	return nil
}
func (v *memVault) Token(n string) (string, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if t, ok := v.m[n]; ok {
		return t, nil
	}
	return "", errors.New("none")
}
func (v *memVault) Delete(n string) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	delete(v.m, n)
	return nil
}

func fakeCipi(t *testing.T) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret-token-123456" {
			w.WriteHeader(401)
			io.WriteString(w, `{"error":"Unauthenticated."}`)
			return
		}
		switch r.Method + " " + r.URL.Path {
		case "GET /api/status":
			io.WriteString(w, `{"data":{"system":{"ip":"203.0.113.10","cipi":"5.26.0","api":"1.56"}}}`)
		case "GET /api/ip-whitelist":
			io.WriteString(w, `{"data":{"client_ip":"198.51.100.4","entries":["*"]}}`)
		case "POST /api/dbs/uploads":
			io.WriteString(w, `{"data":{"upload_id":"u1","chunk_size":4,"chunks":3}}`)
		case "POST /api/dbs/uploads/u1/chunks":
			io.WriteString(w, `{"data":{"ok":true}}`)
		default:
			w.WriteHeader(404)
			io.WriteString(w, `{"error":"Not found"}`)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestTokensStayOutOfFileAndInterface(t *testing.T) {
	dir := t.TempDir()
	v := &memVault{m: map[string]string{}}
	cipi := fakeCipi(t)
	var events []string
	svc := New(store.Open(dir, v), func(e string, _ any) { events = append(events, e) })

	res, _ := svc.Handlers()["servers:save"](map[string]any{"name": "fra1", "url": cipi.URL, "token": "Bearer secret-token-123456"})
	out := res.(map[string]any)
	if out["ok"] != true {
		t.Fatalf("save: %v", out)
	}
	test := out["test"].(map[string]any)
	if test["ok"] != true || test["client_ip"] != "198.51.100.4" || test["whitelist_open"] != true || test["cipi"] != "5.26.0" {
		t.Fatalf("test: %v", test)
	}
	disk, _ := os.ReadFile(filepath.Join(dir, "cipi-desktop.json"))
	if strings.Contains(string(disk), "secret-token") {
		t.Fatal("token written to the file")
	}
	pub := svc.Store.PublicServers()[0]
	j, _ := json.Marshal(pub)
	if strings.Contains(string(j), "secret-token") || pub.TokenHint == nil || *pub.TokenHint != "…3456" || pub.TokenStored != "keychain" {
		t.Fatalf("public server: %s", j)
	}
	if pub.IP == nil || *pub.IP != "203.0.113.10" {
		t.Fatalf("the IP is synced from /status: %v", pub.IP)
	}
	if v.m["fra1"] != "secret-token-123456" {
		t.Fatal("token not in the vault")
	}
}

func TestValidationAndCalls(t *testing.T) {
	v := &memVault{m: map[string]string{}}
	cipi := fakeCipi(t)
	svc := New(store.Open(t.TempDir(), v), nil)
	h := svc.Handlers()

	res, _ := h["servers:save"](map[string]any{"name": "local", "url": "", "token": "x"})
	errs := res.(map[string]any)["errors"].(map[string]string)
	if errs["name"] == "" || errs["url"] == "" || errs["token"] == "" {
		t.Fatalf("validation: %v", errs)
	}

	res, _ = h["servers:save"](map[string]any{"name": "fra1", "url": cipi.URL, "token": "secret-token-123456"})
	id := float64(res.(map[string]any)["id"].(int))

	call := svc.Call(map[string]any{"serverId": id, "path": "/missing"})
	if call["ok"] != false || call["error"].(map[string]any)["status"] != 404 {
		t.Fatalf("404: %v", call)
	}
	many := svc.Many(map[string]any{"serverIds": []any{id, float64(99)}, "path": "/status"})
	if len(many) != 1 || many["1"].(map[string]any)["error"] != nil {
		t.Fatalf("many: %v", many)
	}

	dump := filepath.Join(t.TempDir(), "shop.sql")
	os.WriteFile(dump, []byte("0123456789"), 0o600)
	var progress int
	svc.Emit = func(e string, _ any) {
		if e == "dbupload:progress" {
			progress++
		}
	}
	up := svc.UploadDump(map[string]any{"serverId": id, "file": dump, "uploadKey": "k"})
	if up["ok"] != true || up["upload_id"] != "u1" || progress != 3 {
		t.Fatalf("upload: %v progress=%d", up, progress)
	}
	bad := svc.UploadDump(map[string]any{"serverId": id, "file": filepath.Join(filepath.Dir(dump), "x.txt")})
	if bad["ok"] != false {
		t.Fatalf("a non-dump must be refused: %v", bad)
	}
}

func TestLegacyMigration(t *testing.T) {
	dir := t.TempDir()
	pw := []byte("electron-pw")
	legacyFile := map[string]any{
		"version": 1, "nextId": 3,
		"servers": []any{
			map[string]any{"id": 1, "name": "fra1", "url": "https://fra1.example.com", "token": legacy.Encrypt("tok-fra1-0123456789", pw)},
			map[string]any{"id": 2, "name": "nyc1", "url": "https://nyc1.example.com", "token": "garbage"},
		},
		"settings": map[string]any{"theme": "dark"},
	}
	data, _ := json.Marshal(legacyFile)
	os.WriteFile(filepath.Join(dir, "cipi-desktop.json"), data, 0o600)

	v := &memVault{m: map[string]string{}}
	st := store.Open(dir, v)
	if st.Settings()["theme"] != "dark" || st.Settings()["fleetView"] != true {
		t.Fatalf("settings kept and completed: %v", st.Settings())
	}
	moved, left := st.MigrateLegacy(func(s string) (string, error) { return legacy.Decrypt(s, pw) })
	if len(moved) != 1 || moved[0] != "fra1" || len(left) != 1 || v.m["fra1"] != "tok-fra1-0123456789" {
		t.Fatalf("moved=%v left=%v vault=%v", moved, left, v.m)
	}
	disk, _ := os.ReadFile(filepath.Join(dir, "cipi-desktop.json"))
	if strings.Contains(string(disk), "v10") || !strings.Contains(string(disk), `"token_ref": "keychain"`) {
		t.Fatalf("file after migration: %s", disk)
	}
	if _, tok, ok := st.Credentials(1); !ok || tok != "tok-fra1-0123456789" {
		t.Fatal("credentials after migration")
	}
	if p := st.PublicServer(2); p.LastError == nil || p.TokenStored != "legacy" {
		t.Fatalf("an unreadable token says so: %+v", p)
	}
}

func TestRenameMovesProfile(t *testing.T) {
	v := &memVault{m: map[string]string{}}
	cipi := fakeCipi(t)
	svc := New(store.Open(t.TempDir(), v), nil)
	res, _ := svc.Handlers()["servers:save"](map[string]any{"name": "fra1", "url": cipi.URL, "token": "secret-token-123456"})
	id := float64(res.(map[string]any)["id"].(int))
	res, _ = svc.Handlers()["servers:save"](map[string]any{"id": id, "name": "frankfurt", "url": cipi.URL})
	if res.(map[string]any)["ok"] != true || v.m["frankfurt"] != "secret-token-123456" || v.m["fra1"] != "" {
		t.Fatalf("rename: %v vault=%v", res, v.m)
	}
	svc.Handlers()["servers:remove"](map[string]any{"id": id})
	if len(v.m) != 0 || len(svc.Store.PublicServers()) != 0 {
		t.Fatal("remove leaves nothing behind")
	}
}
