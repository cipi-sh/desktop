// cipid is the daemon of Cipi Desktop. The app starts it with the window
// (and it outlives the window while the local environment runs); cipi-cli's
// "local" commands talk to it too.
//
//	cipid                         the app's daemon, on ~/.cipi/local/cipid.sock
//	cipid --preview :5199         the interface in a browser, for UI work
//	cipid --preview :5199 --demo http://127.0.0.1:8787
//	                              … with cipi/gui's demo API registered
package main

import (
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"

	pl "github.com/cipi-sh/cli/pkg/local"
	"github.com/cipi-sh/desktop/daemon/internal/keychain"
	"github.com/cipi-sh/desktop/daemon/internal/legacy"
	"github.com/cipi-sh/desktop/daemon/internal/local"
	"github.com/cipi-sh/desktop/daemon/internal/server"
	"github.com/cipi-sh/desktop/daemon/internal/service"
	"github.com/cipi-sh/desktop/daemon/internal/store"
	"github.com/cipi-sh/desktop/daemon/internal/vault"
)

// Version is set at build time.
var Version = "dev"

func main() {
	socket := flag.String("socket", pl.SocketPath(), "Unix socket to listen on")
	dataDir := flag.String("data", store.Dir(), "folder of cipi-desktop.json")
	preview := flag.String("preview", "", "serve the interface in a browser on this address (development)")
	renderer := flag.String("renderer", "src/renderer", "folder of the interface, in preview mode")
	demo := flag.String("demo", "", "register the servers of cipi/gui's demo API at this URL (preview mode)")
	version := flag.Bool("version", false, "print the version")
	flag.Parse()

	if *version {
		fmt.Println(Version)
		return
	}

	hub := server.NewHub()
	if *preview != "" {
		runPreview(*preview, *renderer, *dataDir, *demo, hub)
		return
	}

	st := store.Open(*dataDir, vault.Profiles{})
	migrateLegacyTokens(st)
	env := newEnv(st, hub, *socket, 80, 443)
	conn := newConnectors(st, keychain.Default(), phpFor(env))
	defer conn.Close()
	defer env.Stop()
	svc := service.New(st, func(event string, payload any) {
		if event == "servers-changed" {
			conn.Refresh() // DNS records may point at a server by name
		}
		hub.Emit(event, payload)
	})

	ln, err := server.ListenSocket(*socket)
	if err != nil {
		log.Fatal(err)
	}
	handlers := svc.Handlers()
	for k, h := range connectorHandlers(conn) {
		handlers[k] = h
	}
	for k, h := range localHandlers(env) {
		handlers[k] = h
	}
	for k, h := range gitHandlers(st, env, svc, hub.Emit) {
		handlers[k] = h
	}
	go startLocal(env)
	handlers["daemon:info"] = func(map[string]any) (any, error) {
		return map[string]any{"version": Version, "socket": *socket, "dataPath": *dataDir}, nil
	}
	go stopOnSignal(ln)
	if err := server.Serve(ln, server.Handler(server.Options{Handlers: handlers, Hub: hub, Local: env.Handler()})); err != nil && !errors.Is(err, net.ErrClosed) && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}

// migrateLegacyTokens moves the tokens the Electron app encrypted into the
// Keychain, once: macOS asks the user to let cipid read the old key.
func migrateLegacyTokens(st *store.Store) {
	pending := false
	for _, p := range st.PublicServers() {
		if p.TokenStored == "legacy" {
			pending = true
		}
	}
	if !pending {
		return
	}
	password, err := legacy.Password()
	if err != nil {
		log.Printf("tokens of the previous version not moved: %v", err)
		st.MigrateLegacy(func(string) (string, error) { return "", err })
		return
	}
	moved, left := st.MigrateLegacy(func(stored string) (string, error) { return legacy.Decrypt(stored, password) })
	log.Printf("tokens moved to the Keychain: %d, to paste again: %d", len(moved), len(left))
}

func stopOnSignal(ln net.Listener) {
	c := make(chan os.Signal, 1)
	signal.Notify(c, syscall.SIGINT, syscall.SIGTERM)
	<-c
	ln.Close()
}

// memoryVault keeps tokens in memory: the browser preview only.
type memoryVault map[string]string

func (m memoryVault) Save(name, _, token string) error { m[name] = token; return nil }
func (m memoryVault) Token(name string) (string, error) {
	if t, ok := m[name]; ok {
		return t, nil
	}
	return "", errors.New("no token")
}
func (m memoryVault) Delete(name string) error { delete(m, name); return nil }

func runPreview(addr, renderer, dataDir, demo string, hub *server.Hub) {
	if dataDir == store.Dir() {
		dataDir = filepath.Join(os.TempDir(), "cipi-desktop-preview")
	}
	_ = os.RemoveAll(dataDir) // tokens live in memory: start from scratch
	st := store.Open(dataDir, memoryVault{})
	svc := service.New(st, hub.Emit)
	// The local environment of the preview: its own folders, ports 8080/8443, socket in the data folder.
	env := newEnv(st, hub, filepath.Join(dataDir, "cipid.sock"), 8080, 8443)
	env.Paths = local.NewPaths(filepath.Join(dataDir, "local"), filepath.Join(dataDir, "local", "data"))
	conn := newConnectors(st, &keychain.Memory{}, phpFor(env))
	if demo != "" && len(st.PublicServers()) == 0 {
		for _, p := range [][2]string{{"production", "fra1"}, {"clients", "nyc1"}, {"staging", "staging"}} {
			_, _ = st.Add(p[0], strings.TrimRight(demo, "/")+"/"+p[1], nil, "demo-token-"+p[1]+"-0123456789")
		}
		log.Printf("registered the demo servers on %s", demo)
	}
	handlers := svc.Handlers()
	for k, h := range connectorHandlers(conn) {
		handlers[k] = h
	}
	for k, h := range localHandlers(env) {
		handlers[k] = h
	}
	for k, h := range gitHandlers(st, env, svc, hub.Emit) {
		handlers[k] = h
	}
	if sockLn, err := server.ListenSocket(env.Socket); err == nil {
		go server.Serve(sockLn, server.Handler(server.Options{Handlers: handlers, Hub: hub, Local: env.Handler()}))
	}
	go startLocal(env)
	// What the window answers itself in the app, stubbed for the browser.
	stub := func(v any) service.Handler { return func(map[string]any) (any, error) { return v, nil } }
	// CIPI_PREVIEW_UPDATE=2.1.0 makes the preview announce that version, with
	// the notes of the newest section of CHANGELOG.md: the update bar can be
	// seen without a release. Install does nothing here.
	previewUpdate := os.Getenv("CIPI_PREVIEW_UPDATE")
	handlers["app:info"] = stub(map[string]any{"version": Version, "shell": "browser preview", "platform": "browser", "encryption": "development", "dataPath": dataDir, "isDev": true, "updatesInPreview": previewUpdate != ""})
	handlers["update:check"] = func(map[string]any) (any, error) {
		if previewUpdate == "" {
			return map[string]any{"configured": false, "available": false, "current": Version}, nil
		}
		notes, _ := os.ReadFile(filepath.Join(renderer, "..", "..", "CHANGELOG.md"))
		return map[string]any{"configured": true, "available": true, "version": previewUpdate, "current": Version, "notes": latestNotes(string(notes))}, nil
	}
	handlers["update:install"] = func(map[string]any) (any, error) {
		log.Println("update:install — nothing to install in the preview")
		return map[string]any{"installed": false}, nil
	}
	handlers["shell:open"] = func(a map[string]any) (any, error) { log.Println("open", a["url"]); return nil, nil }
	handlers["clipboard:write"] = stub(true)
	handlers["dialog:confirm"] = stub(true)
	handlers["dialog:open-dump"] = stub(nil)
	handlers["dialog:export-connections"] = stub(false)
	handlers["dialog:import-connections"] = stub(nil)
	handlers["notify"] = func(a map[string]any) (any, error) {
		log.Println("notify:", a["title"], "—", a["body"])
		return false, nil
	}
	handlers["badge"] = stub(true)
	handlers["theme:set"] = func(a map[string]any) (any, error) { return a["theme"], nil }

	ln, err := net.Listen("tcp", previewAddr(addr))
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("Cipi preview on http://%s (data in %s)", ln.Addr(), dataDir)
	log.Fatal(server.Serve(ln, server.Handler(server.Options{Handlers: handlers, Hub: hub, Renderer: renderer, Local: env.Handler()})))
}

// previewAddr keeps the preview on the loopback interface.
func previewAddr(addr string) string {
	if strings.HasPrefix(addr, ":") {
		return "127.0.0.1" + addr
	}
	return addr
}

// latestNotes is the body of the first "## [x.y.z]" section of a changelog.
func latestNotes(changelog string) string {
	var out []string
	in := false
	for _, line := range strings.Split(changelog, "\n") {
		if strings.HasPrefix(line, "## ") {
			if in {
				break
			}
			in = strings.HasPrefix(line, "## [") && !strings.HasPrefix(line, "## [Unreleased]")
			continue
		}
		if in {
			out = append(out, line)
		}
	}
	return strings.TrimSpace(strings.Join(out, "\n"))
}
