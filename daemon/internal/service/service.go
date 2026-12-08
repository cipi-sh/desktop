// Package service is the work behind every channel of the interface that
// does not need the window itself: connections, API calls, settings, dump
// uploads. It is the Electron app's main-process Service, in Go, with the
// same channels, arguments and answers.
package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/cipi-sh/cli/pkg/config"
	"github.com/cipi-sh/desktop/daemon/internal/cipiapi"
	"github.com/cipi-sh/desktop/daemon/internal/store"
)

// Emitter sends an event to the interface.
type Emitter func(event string, payload any)

// Handler answers one channel.
type Handler func(args map[string]any) (any, error)

// Service is safe for concurrent use.
type Service struct {
	Store *store.Store
	Emit  Emitter
	HTTP  *http.Client

	mu           sync.Mutex
	uploads      map[string]*upload
	changedTimer *time.Timer
}

type upload struct{ cancelled bool }

// New returns a service over a store.
func New(st *store.Store, emit Emitter) *Service {
	if emit == nil {
		emit = func(string, any) {}
	}
	return &Service{Store: st, Emit: emit, uploads: map[string]*upload{}}
}

// Handlers by channel.
func (s *Service) Handlers() map[string]Handler {
	return map[string]Handler{
		"servers:list":     func(map[string]any) (any, error) { return s.Store.PublicServers(), nil },
		"servers:save":     s.saveServer,
		"servers:test":     func(a map[string]any) (any, error) { return s.TestServer(intArg(a, "id")), nil },
		"servers:toggle":   s.toggleServer,
		"servers:remove":   s.removeServer,
		"servers:export":   func(map[string]any) (any, error) { return s.Store.Export(), nil },
		"servers:import":   func(a map[string]any) (any, error) { return s.ImportServers(a["list"]), nil },
		"api:call":         func(a map[string]any) (any, error) { return s.Call(a), nil },
		"api:many":         func(a map[string]any) (any, error) { return s.Many(a), nil },
		"settings:get":     func(map[string]any) (any, error) { return s.Store.Settings(), nil },
		"settings:set":     func(a map[string]any) (any, error) { return s.Store.UpdateSettings(a), nil },
		"backups:get":      func(a map[string]any) (any, error) { return s.Store.Backups(intArg(a, "serverId")), nil },
		"backups:remember": s.rememberBackup,
		"dbupload:start":   func(a map[string]any) (any, error) { return s.UploadDump(a), nil },
		"dbupload:cancel":  s.cancelUpload,
	}
}

// ── helpers ──────────────────────────────────────────────────────────────

func intArg(a map[string]any, key string) int {
	switch v := a[key].(type) {
	case float64:
		return int(v)
	case int:
		return v
	case string:
		var n int
		fmt.Sscanf(v, "%d", &n)
		return n
	}
	return 0
}

func strArg(a map[string]any, key string) string {
	if v, ok := a[key].(string); ok {
		return v
	}
	return ""
}

// Client returns an API client for a server, wired to mark it connected or
// failing.
func (s *Service) Client(serverID int) (*cipiapi.Client, error) {
	endpoint, token, ok := s.Store.Credentials(serverID)
	if !ok {
		if s.Store.Server(serverID) != nil {
			return nil, &cipiapi.Error{Message: "The API token of this server cannot be read from the Keychain. Edit the connection and paste the token again.", Status: 400}
		}
		return nil, &cipiapi.Error{Message: "No server selected. Add a server first.", Status: 400}
	}
	return &cipiapi.Client{
		URL:     endpoint,
		Token:   token,
		Timeout: time.Duration(s.Store.SettingNumber("httpTimeout")) * time.Second,
		HTTP:    s.HTTP,
		OnConnected: func() {
			if s.Store.MarkConnected(serverID) {
				s.serversChanged()
			}
		},
		OnError: func(msg string) {
			if s.Store.MarkError(serverID, msg) {
				s.serversChanged()
			}
		},
	}, nil
}

func (s *Service) serversChanged() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.changedTimer != nil {
		s.changedTimer.Stop()
	}
	s.changedTimer = time.AfterFunc(150*time.Millisecond, func() {
		s.Emit("servers-changed", s.Store.PublicServers())
	})
}

func errorBody(err error) map[string]any {
	e := cipiapi.ToError(err)
	return map[string]any{"message": e.Message, "status": e.Status, "details": e.Details}
}

// ── API ──────────────────────────────────────────────────────────────────

// Call is one API call. It never fails across the bridge: {ok, body} or
// {ok: false, error}.
func (s *Service) Call(a map[string]any) map[string]any {
	serverID := intArg(a, "serverId")
	method := strArg(a, "method")
	if method == "" {
		method = "get"
	}
	path := strArg(a, "path")
	opts := cipiapi.Options{}
	if q, ok := a["query"].(map[string]any); ok {
		opts.Query = q
	}
	if d, ok := a["data"].(map[string]any); ok {
		opts.Data = d
	}
	if r, ok := a["raw"].(string); ok {
		opts.Raw = &r
	}
	if t, ok := a["timeout"].(float64); ok && t > 0 {
		opts.Timeout = time.Duration(t) * time.Second
	} else if slow, _ := a["slow"].(bool); slow {
		opts.Timeout = time.Duration(max(s.Store.SettingNumber("httpDiskTimeout"), s.Store.SettingNumber("httpTimeout"))) * time.Second
	}

	client, err := s.Client(serverID)
	if err != nil {
		return map[string]any{"ok": false, "error": errorBody(err)}
	}
	body, err := client.Request(method, path, opts)
	if err != nil {
		return map[string]any{"ok": false, "error": errorBody(err)}
	}
	if path == "/status" && strings.EqualFold(method, "get") {
		if m, ok := body.(map[string]any); ok {
			s.syncIP(serverID, m["data"])
		}
	}
	return map[string]any{"ok": true, "body": body}
}

// Many GETs one path on many servers at once.
func (s *Service) Many(a map[string]any) map[string]any {
	path := strArg(a, "path")
	markErrors := true
	if v, ok := a["markErrors"].(bool); ok {
		markErrors = v
	}
	var ids []int
	if list, ok := a["serverIds"].([]any); ok {
		for _, v := range list {
			if f, ok := v.(float64); ok && s.Store.Server(int(f)) != nil {
				ids = append(ids, int(f))
			}
		}
	}
	out := map[string]any{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, id := range ids {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			result := map[string]any{"data": nil, "error": nil, "status": nil}
			client, err := s.Client(id)
			if err == nil {
				if !markErrors {
					client.OnError = nil
				}
				var body any
				body, err = client.Request("get", path, cipiapi.Options{})
				if err == nil {
					var data any = []any{}
					if m, ok := body.(map[string]any); ok {
						if d, ok := m["data"]; ok && d != nil {
							data = d
						}
					}
					if path == "/status" {
						s.syncIP(id, data)
					}
					result["data"] = data
				}
			}
			if err != nil {
				e := cipiapi.ToError(err)
				result["error"], result["status"] = e.Message, e.Status
			}
			mu.Lock()
			out[fmt.Sprint(id)] = result
			mu.Unlock()
		}(id)
	}
	wg.Wait()
	return out
}

func (s *Service) syncIP(serverID int, status any) {
	m, ok := status.(map[string]any)
	if !ok {
		return
	}
	system, _ := m["system"].(map[string]any)
	if system == nil {
		return
	}
	ip, _ := system["ip"].(string)
	if ip == "" {
		ip, _ = system["ipv4"].(string)
	}
	srv := s.Store.Server(serverID)
	if srv == nil || net.ParseIP(ip) == nil || (srv.IP != nil && *srv.IP == ip) {
		return
	}
	ipPtr := &ip
	_ = s.Store.Update(serverID, store.Fields{IP: &ipPtr})
	s.serversChanged()
}

// ── Connections ──────────────────────────────────────────────────────────

var nameRe = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)

func (s *Service) saveServer(a map[string]any) (any, error) {
	id := intArg(a, "id")
	name := strings.TrimSpace(strArg(a, "name"))
	endpoint := cipiapi.NormalizeURL(strArg(a, "url"))
	ip := strings.TrimSpace(strArg(a, "ip"))
	token := cipiapi.NormalizeToken(strArg(a, "token"))

	errs := map[string]string{}
	switch {
	case name == "":
		errs["name"] = "The name is required."
	case len(name) > 64 || !nameRe.MatchString(name):
		errs["name"] = "Use letters, numbers, hyphens and underscores only."
	case config.ValidateProfileName(name) != nil:
		// Each server is also a cipi-cli profile.
		errs["name"] = "Start with a letter or a number; \"local\" is reserved by cipi-cli."
	case s.Store.NameTaken(name, id):
		errs["name"] = "A server with this name already exists."
	}
	if endpoint == "" {
		errs["url"] = "The API URL is required."
	} else if u, err := url.Parse(endpoint); err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		errs["url"] = "Enter a valid URL, e.g. https://vps.example.com"
	}
	if ip != "" && net.ParseIP(ip) == nil {
		errs["ip"] = "Enter a valid IPv4 or IPv6 address."
	}
	if id == 0 && token == "" {
		errs["token"] = "Paste the API token."
	} else if token != "" && len(token) < 10 {
		errs["token"] = "The API token looks too short."
	}
	if len(errs) > 0 {
		return map[string]any{"ok": false, "errors": errs}, nil
	}

	if ip == "" {
		ip = resolveIP(endpoint)
	}
	var ipPtr *string
	if ip != "" {
		ipPtr = &ip
	}

	serverID := id
	if id != 0 {
		var noErr *string
		if err := s.Store.Update(id, store.Fields{Name: &name, URL: &endpoint, IP: &ipPtr, LastError: &noErr, Token: token}); err != nil {
			return map[string]any{"ok": false, "errors": map[string]string{"token": err.Error()}}, nil
		}
	} else {
		newID, err := s.Store.Add(name, endpoint, ipPtr, token)
		if err != nil {
			return map[string]any{"ok": false, "errors": map[string]string{"name": err.Error()}}, nil
		}
		serverID = newID
	}

	test := s.TestServer(serverID)
	s.serversChanged()
	return map[string]any{"ok": true, "id": serverID, "test": test, "server": s.Store.PublicServer(serverID)}, nil
}

// TestServer calls GET /status, then the IP whitelist to tell which address
// this Mac calls from.
func (s *Service) TestServer(id int) map[string]any {
	defer s.serversChanged()
	client, err := s.Client(id)
	if err != nil {
		return map[string]any{"ok": false, "message": cipiapi.ToError(err).Message}
	}
	body, err := client.Request("get", "/status", cipiapi.Options{})
	if err != nil {
		return map[string]any{"ok": false, "message": cipiapi.ToError(err).Message}
	}
	status, _ := body.(map[string]any)["data"].(map[string]any)
	s.syncIP(id, status)
	system, _ := status["system"].(map[string]any)
	result := map[string]any{"ok": true, "message": "Connected", "cipi": nil, "api": nil, "client_ip": nil}
	if system != nil {
		result["cipi"], result["api"] = system["cipi"], system["api"]
	}
	if wl, err := client.Request("get", "/ip-whitelist", cipiapi.Options{}); err == nil {
		if list, ok := wl.(map[string]any)["data"].(map[string]any); ok {
			if cip, _ := list["client_ip"].(string); net.ParseIP(cip) != nil {
				result["client_ip"] = cip
				open, _ := list["allow_all"].(bool)
				if entries, ok := list["entries"].([]any); ok {
					for _, e := range entries {
						if e == "*" {
							open = true
						}
					}
				}
				result["whitelist_open"] = open
			}
		}
	}
	return result
}

func (s *Service) toggleServer(a map[string]any) (any, error) {
	id := intArg(a, "id")
	srv := s.Store.Server(id)
	if srv == nil {
		return nil, nil
	}
	active := !(srv.IsActive == nil || *srv.IsActive)
	_ = s.Store.Update(id, store.Fields{IsActive: &active})
	s.serversChanged()
	return s.Store.PublicServer(id), nil
}

func (s *Service) removeServer(a map[string]any) (any, error) {
	if err := s.Store.Remove(intArg(a, "id")); err != nil {
		return nil, err
	}
	s.serversChanged()
	return true, nil
}

// ImportServers adds connections exported from another Mac: names and URLs
// only, each token pasted again.
func (s *Service) ImportServers(list any) map[string]any {
	items, _ := list.([]any)
	added := 0
	for _, it := range items {
		m, _ := it.(map[string]any)
		if m == nil {
			continue
		}
		name := strings.TrimSpace(strArg(m, "name"))
		endpoint := cipiapi.NormalizeURL(strArg(m, "url"))
		if name == "" || endpoint == "" || s.Store.NameTaken(name, 0) {
			continue
		}
		var ip *string
		if v := strArg(m, "ip"); v != "" {
			ip = &v
		}
		s.Store.ImportWithoutToken(name, endpoint, ip)
		added++
	}
	if added > 0 {
		s.serversChanged()
	}
	return map[string]any{"added": added}
}

func (s *Service) rememberBackup(a map[string]any) (any, error) {
	s.Store.RememberBackup(intArg(a, "serverId"), strArg(a, "database"), strArg(a, "file"))
	return nil, nil
}

// ── Dump upload in chunks ────────────────────────────────────────────────

var dumpRe = regexp.MustCompile(`(?i)\.sql(\.gz)?$`)

// UploadDump sends a .sql or .sql.gz from this Mac to the server chunk by
// chunk, with progress events. The restore is a separate call.
func (s *Service) UploadDump(a map[string]any) map[string]any {
	serverID := intArg(a, "serverId")
	file := strArg(a, "file")
	key := strArg(a, "uploadKey")
	if key == "" {
		key = fmt.Sprint(time.Now().UnixMilli())
	}
	state := &upload{}
	s.mu.Lock()
	s.uploads[key] = state
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.uploads, key)
		s.mu.Unlock()
	}()

	var uploadID string
	fail := func(err error) map[string]any {
		if uploadID != "" {
			if c, cerr := s.Client(serverID); cerr == nil {
				_, _ = c.Request("delete", "/dbs/uploads/"+url.PathEscape(uploadID), cipiapi.Options{})
			}
		}
		return map[string]any{"ok": false, "error": errorBody(err)}
	}

	client, err := s.Client(serverID)
	if err != nil {
		return fail(err)
	}
	info, err := os.Stat(file)
	if err != nil {
		return fail(&cipiapi.Error{Message: "The dump cannot be read: " + err.Error(), Status: 422})
	}
	filename := filepath.Base(file)
	if !dumpRe.MatchString(filename) {
		return fail(&cipiapi.Error{Message: "Choose a .sql or .sql.gz dump.", Status: 422})
	}
	started, err := client.Request("post", "/dbs/uploads", cipiapi.Options{Data: map[string]any{"filename": filename, "size": info.Size()}})
	if err != nil {
		return fail(err)
	}
	data, _ := started.(map[string]any)["data"].(map[string]any)
	uploadID, _ = data["upload_id"].(string)
	if uploadID == "" {
		return fail(&cipiapi.Error{Message: "The server did not start the upload.", Status: 502})
	}
	chunkSize := int64(4 * 1024 * 1024)
	if v, ok := data["chunk_size"].(float64); ok && v > 0 {
		chunkSize = int64(v)
	}
	chunks := int((info.Size() + chunkSize - 1) / chunkSize)
	if v, ok := data["chunks"].(float64); ok && v > 0 {
		chunks = int(v)
	}

	f, err := os.Open(file)
	if err != nil {
		return fail(err)
	}
	defer f.Close()
	var sent int64
	buf := make([]byte, chunkSize)
	for index := 0; index < chunks; index++ {
		s.mu.Lock()
		cancelled := state.cancelled
		s.mu.Unlock()
		if cancelled {
			return fail(&cipiapi.Error{Message: "Upload stopped.", Status: 499})
		}
		n, err := f.ReadAt(buf, int64(index)*chunkSize)
		if err != nil && !errors.Is(err, io.EOF) {
			return fail(err)
		}
		if _, err := client.SendChunk(uploadID, index, buf[:n]); err != nil {
			return fail(err)
		}
		sent += int64(n)
		s.Emit("dbupload:progress", map[string]any{"uploadKey": key, "sent": sent, "size": info.Size()})
	}
	return map[string]any{"ok": true, "upload_id": uploadID}
}

func (s *Service) cancelUpload(a map[string]any) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if st := s.uploads[strArg(a, "uploadKey")]; st != nil {
		st.cancelled = true
	}
	return true, nil
}

func resolveIP(endpoint string) string {
	u, err := url.Parse(endpoint)
	if err != nil {
		return ""
	}
	host := u.Hostname()
	if net.ParseIP(host) != nil {
		return host
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	addrs, err := net.DefaultResolver.LookupHost(ctx, host)
	if err != nil || len(addrs) == 0 {
		return ""
	}
	return addrs[0]
}

// Decode reads a request body into handler arguments.
func Decode(data []byte) map[string]any {
	args := map[string]any{}
	if len(data) > 0 {
		_ = json.Unmarshal(data, &args)
	}
	return args
}
