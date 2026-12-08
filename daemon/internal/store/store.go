// Package store is what Cipi Desktop keeps between launches, in one JSON
// file in ~/Library/Application Support/Cipi/cipi-desktop.json — the file of
// the Electron app, read as it is: connections, settings and remembered
// backup files.
//
// API tokens are not in the file. Each server is also a cipi-cli profile:
// its token is in the macOS Keychain (service sh.cipi.cli, account = the
// server's name) and its endpoint in ~/.cipi/config.json, so cipi-cli sees
// every server of the app and the reverse.
package store

import (
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Server is one connection, as kept on disk.
type Server struct {
	ID              int     `json:"id"`
	Name            string  `json:"name"`
	URL             string  `json:"url"`
	IP              *string `json:"ip"`
	IsActive        *bool   `json:"is_active,omitempty"`
	LastConnectedAt *string `json:"last_connected_at"`
	LastError       *string `json:"last_error"`
	CreatedAt       *string `json:"created_at"`
	// Token is only read: the encrypted token of the Electron app, moved to
	// the Keychain by Migrate and then removed.
	Token *string `json:"token,omitempty"`
	// TokenRef is "keychain" once the token is there.
	TokenRef string `json:"token_ref,omitempty"`
}

func (s *Server) active() bool { return s.IsActive == nil || *s.IsActive }

// Public is a server as the interface sees it: no token, its last four characters.
type Public struct {
	ID              int     `json:"id"`
	Name            string  `json:"name"`
	URL             string  `json:"url"`
	Host            string  `json:"host"`
	IP              *string `json:"ip"`
	IsActive        bool    `json:"is_active"`
	LastConnectedAt *string `json:"last_connected_at"`
	LastError       *string `json:"last_error"`
	TokenHint       *string `json:"token_hint"`
	CreatedAt       *string `json:"created_at"`
	// TokenStored says where the token is: keychain, legacy (still encrypted
	// by the Electron app) or "" (none).
	TokenStored string `json:"token_stored"`
}

// Vault keeps tokens. The app's is the Keychain through cipi-cli's
// profiles; tests use a map.
type Vault interface {
	// Save stores the token of a server and makes it a cipi-cli profile.
	Save(name, endpoint, token string) error
	// Token reads it back.
	Token(name string) (string, error)
	// Delete removes the token and the profile.
	Delete(name string) error
}

// DefaultSettings are the Electron app's.
func DefaultSettings() map[string]any {
	return map[string]any{
		"theme":           "system",
		"timezone":        "",
		"fleetView":       true,
		"serverNav":       "sidebar",
		"currentServerId": nil,
		"notifyJobs":      true,
		"autoUpdate":      true,
		"jobPollMs":       1500.0,
		"jobPollMax":      400.0,
		"httpTimeout":     30.0,
		"httpDiskTimeout": 180.0,
		"presets":         map[string]any{"artisan": nil, "run": nil},
	}
}

type fileData struct {
	Version  int                          `json:"version"`
	Servers  []*Server                    `json:"servers"`
	Settings map[string]any               `json:"settings"`
	Backups  map[string]map[string]string `json:"backups"`
	NextID   int                          `json:"nextId"`
	// Sections of cipid's other parts: "local" (sites, parked folders,
	// PHP), "connectors" (accounts), "git" (repositories).
	Local      json.RawMessage `json:"local,omitempty"`
	Connectors json.RawMessage `json:"connectors,omitempty"`
	Git        json.RawMessage `json:"git,omitempty"`
}

// Store is safe for concurrent use.
type Store struct {
	mu    sync.Mutex
	file  string
	vault Vault
	data  fileData
	// tokens read once a launch: the Keychain is not asked at every call.
	tokens map[string]string
}

// Dir is where the Electron app kept its data and the app still does.
func Dir() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Library", "Application Support", "Cipi")
}

// Open reads dir/cipi-desktop.json, or starts empty.
func Open(dir string, vault Vault) *Store {
	s := &Store{file: filepath.Join(dir, "cipi-desktop.json"), vault: vault, tokens: map[string]string{}}
	s.data = fileData{Version: 1, Settings: DefaultSettings(), Backups: map[string]map[string]string{}, NextID: 1}
	raw, err := os.ReadFile(s.file)
	if err == nil {
		var fd fileData
		if json.Unmarshal(raw, &fd) == nil {
			s.data.Servers = fd.Servers
			settings := DefaultSettings()
			for k, v := range fd.Settings {
				settings[k] = v
			}
			presets := map[string]any{"artisan": nil, "run": nil}
			if p, ok := fd.Settings["presets"].(map[string]any); ok {
				for k, v := range p {
					presets[k] = v
				}
			}
			settings["presets"] = presets
			s.data.Settings = settings
			if fd.Backups != nil {
				s.data.Backups = fd.Backups
			}
			s.data.Local, s.data.Connectors, s.data.Git = fd.Local, fd.Connectors, fd.Git
			s.data.NextID = fd.NextID
			if s.data.NextID == 0 {
				for _, srv := range s.data.Servers {
					if srv.ID >= s.data.NextID {
						s.data.NextID = srv.ID + 1
					}
				}
				if s.data.NextID == 0 {
					s.data.NextID = 1
				}
			}
		}
	}
	if s.data.Servers == nil {
		s.data.Servers = []*Server{}
	}
	return s
}

// save writes atomically, mode 0600. The caller holds the lock.
func (s *Store) save() error {
	if err := os.MkdirAll(filepath.Dir(s.file), 0o700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.file + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.file)
}

func now() *string {
	t := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	return &t
}

func (s *Store) find(id int) *Server {
	for _, srv := range s.data.Servers {
		if srv.ID == id {
			return srv
		}
	}
	return nil
}

// HostOf is the host (and port, and path) of a URL, for the lists.
func HostOf(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return raw
	}
	host := u.Host
	if u.Path != "" && u.Path != "/" {
		host += strings.TrimSuffix(u.Path, "/")
	}
	return host
}

// tokenOf reads a token, once a launch. The caller holds the lock.
func (s *Store) tokenOf(srv *Server) string {
	if srv.TokenRef != "keychain" {
		return ""
	}
	if t, ok := s.tokens[srv.Name]; ok {
		return t
	}
	t, err := s.vault.Token(srv.Name)
	if err != nil {
		return ""
	}
	s.tokens[srv.Name] = t
	return t
}

func (s *Store) public(srv *Server) Public {
	p := Public{ID: srv.ID, Name: srv.Name, URL: srv.URL, Host: HostOf(srv.URL), IP: srv.IP, IsActive: srv.active(),
		LastConnectedAt: srv.LastConnectedAt, LastError: srv.LastError, CreatedAt: srv.CreatedAt}
	switch {
	case srv.TokenRef == "keychain":
		p.TokenStored = "keychain"
		if t := s.tokenOf(srv); t != "" {
			hint := "…" + t[max(0, len(t)-4):]
			p.TokenHint = &hint
		}
	case srv.Token != nil && *srv.Token != "":
		p.TokenStored = "legacy"
	}
	return p
}

// PublicServers lists the servers by name.
func (s *Store) PublicServers() []Public {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Public, 0, len(s.data.Servers))
	for _, srv := range s.data.Servers {
		out = append(out, s.public(srv))
	}
	sort.SliceStable(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out
}

// PublicServer is one server as the interface sees it.
func (s *Store) PublicServer(id int) *Public {
	s.mu.Lock()
	defer s.mu.Unlock()
	srv := s.find(id)
	if srv == nil {
		return nil
	}
	p := s.public(srv)
	return &p
}

// Server returns a copy of a server.
func (s *Store) Server(id int) *Server {
	s.mu.Lock()
	defer s.mu.Unlock()
	srv := s.find(id)
	if srv == nil {
		return nil
	}
	cp := *srv
	return &cp
}

// IDs of every server.
func (s *Store) IDs() []int {
	s.mu.Lock()
	defer s.mu.Unlock()
	ids := make([]int, 0, len(s.data.Servers))
	for _, srv := range s.data.Servers {
		ids = append(ids, srv.ID)
	}
	return ids
}

// Credentials are what the API client needs: url and token.
func (s *Store) Credentials(id int) (url, token string, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	srv := s.find(id)
	if srv == nil {
		return "", "", false
	}
	t := s.tokenOf(srv)
	return srv.URL, t, t != ""
}

// NameTaken says whether another server has this name (any case).
func (s *Store) NameTaken(name string, exceptID int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, srv := range s.data.Servers {
		if strings.EqualFold(srv.Name, name) && srv.ID != exceptID {
			return true
		}
	}
	return false
}

// Add stores a new server and its token.
func (s *Store) Add(name, endpoint string, ip *string, token string) (int, error) {
	if err := s.vault.Save(name, endpoint, token); err != nil {
		return 0, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	id := s.data.NextID
	s.data.NextID++
	active := true
	s.data.Servers = append(s.data.Servers, &Server{ID: id, Name: name, URL: endpoint, IP: ip, IsActive: &active, CreatedAt: now(), TokenRef: "keychain"})
	s.tokens[name] = token
	return id, s.save()
}

// Fields of an update; nil leaves a field as it is.
type Fields struct {
	Name            *string
	URL             *string
	IP              **string
	IsActive        *bool
	LastError       **string
	LastConnectedAt **string
	Token           string
}

// Update changes a server. A new name or URL moves its profile; a token
// replaces the one in the Keychain.
func (s *Store) Update(id int, f Fields) error {
	s.mu.Lock()
	srv := s.find(id)
	if srv == nil {
		s.mu.Unlock()
		return errors.New("server not found")
	}
	oldName := srv.Name
	newName, newURL := srv.Name, srv.URL
	if f.Name != nil {
		newName = *f.Name
	}
	if f.URL != nil {
		newURL = *f.URL
	}
	token := f.Token
	if token == "" && (newName != oldName || newURL != srv.URL) {
		token = s.tokenOf(srv)
	}
	s.mu.Unlock()

	if token != "" {
		if err := s.vault.Save(newName, newURL, token); err != nil {
			return err
		}
		if newName != oldName {
			_ = s.vault.Delete(oldName)
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	srv = s.find(id)
	if srv == nil {
		return errors.New("server not found")
	}
	if token != "" {
		delete(s.tokens, oldName)
		s.tokens[newName] = token
		srv.TokenRef = "keychain"
		srv.Token = nil
	}
	srv.Name, srv.URL = newName, newURL
	if f.IP != nil {
		srv.IP = *f.IP
	}
	if f.IsActive != nil {
		v := *f.IsActive
		srv.IsActive = &v
	}
	if f.LastError != nil {
		srv.LastError = *f.LastError
	}
	if f.LastConnectedAt != nil {
		srv.LastConnectedAt = *f.LastConnectedAt
	}
	return s.save()
}

// Remove deletes a server, its token and its profile.
func (s *Store) Remove(id int) error {
	s.mu.Lock()
	srv := s.find(id)
	if srv == nil {
		s.mu.Unlock()
		return nil
	}
	name := srv.Name
	kept := s.data.Servers[:0]
	for _, x := range s.data.Servers {
		if x.ID != id {
			kept = append(kept, x)
		}
	}
	s.data.Servers = kept
	delete(s.data.Backups, itoa(id))
	delete(s.tokens, name)
	err := s.save()
	s.mu.Unlock()
	if verr := s.vault.Delete(name); verr != nil && err == nil {
		err = verr
	}
	return err
}

// ImportWithoutToken adds a server exported from another Mac: disabled
// until its token is pasted.
func (s *Store) ImportWithoutToken(name, endpoint string, ip *string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	id := s.data.NextID
	s.data.NextID++
	inactive := false
	msg := "No API token yet — edit the connection and paste it."
	s.data.Servers = append(s.data.Servers, &Server{ID: id, Name: name, URL: endpoint, IP: ip, IsActive: &inactive, LastError: &msg, CreatedAt: now()})
	_ = s.save()
}

// MarkConnected refreshes last_connected_at at most once a minute. True when
// what the interface shows changed.
func (s *Store) MarkConnected(id int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	srv := s.find(id)
	if srv == nil {
		return false
	}
	recent := false
	if srv.LastConnectedAt != nil {
		if t, err := time.Parse(time.RFC3339, *srv.LastConnectedAt); err == nil && time.Since(t) < time.Minute {
			recent = true
		}
	}
	if srv.LastError == nil && recent {
		return false
	}
	changed := srv.LastError != nil
	srv.LastConnectedAt = now()
	srv.LastError = nil
	_ = s.save()
	return changed || !recent
}

// MarkError records why the last call failed. True when it changed.
func (s *Store) MarkError(id int, message string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	srv := s.find(id)
	if srv == nil || (srv.LastError != nil && *srv.LastError == message) {
		return false
	}
	srv.LastError = &message
	_ = s.save()
	return true
}

// Settings, with where tokens are kept.
func (s *Store) Settings() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := map[string]any{}
	for k, v := range s.data.Settings {
		out[k] = v
	}
	out["encryption"] = "keychain"
	return out
}

// UpdateSettings applies known keys only.
func (s *Store) UpdateSettings(patch map[string]any) map[string]any {
	s.mu.Lock()
	defaults := DefaultSettings()
	for k, v := range patch {
		if _, known := defaults[k]; known {
			s.data.Settings[k] = v
		}
	}
	presets := map[string]any{"artisan": nil, "run": nil}
	if p, ok := s.data.Settings["presets"].(map[string]any); ok {
		for k, v := range p {
			presets[k] = v
		}
	}
	s.data.Settings["presets"] = presets
	_ = s.save()
	s.mu.Unlock()
	return s.Settings()
}

// SettingNumber reads a numeric setting.
func (s *Store) SettingNumber(key string) float64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	if f, ok := s.data.Settings[key].(float64); ok {
		return f
	}
	if f, ok := DefaultSettings()[key].(float64); ok {
		return f
	}
	return 0
}

// Backups remembered for a server: database => file.
func (s *Store) Backups(serverID int) map[string]string {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := map[string]string{}
	for k, v := range s.data.Backups[itoa(serverID)] {
		out[k] = v
	}
	return out
}

// RememberBackup keeps the last restored file of a database.
func (s *Store) RememberBackup(serverID int, database, file string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := itoa(serverID)
	if s.data.Backups[key] == nil {
		s.data.Backups[key] = map[string]string{}
	}
	s.data.Backups[key][database] = file
	_ = s.save()
}

// Export lists names and URLs, never tokens.
func (s *Store) Export() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []map[string]any{}
	for _, srv := range s.data.Servers {
		out = append(out, map[string]any{"name": srv.Name, "url": srv.URL, "ip": srv.IP})
	}
	return out
}

func (s *Store) section(name string) *json.RawMessage {
	switch name {
	case "local":
		return &s.data.Local
	case "connectors":
		return &s.data.Connectors
	case "git":
		return &s.data.Git
	}
	return nil
}

// Section reads a part of the file kept by another part of cipid: "local",
// "connectors" or "git", decoded into v. A missing one leaves v as it is.
func (s *Store) Section(name string, v any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw := s.section(name)
	if raw == nil || len(*raw) == 0 {
		return nil
	}
	return json.Unmarshal(*raw, v)
}

// SaveSection replaces a part of the file with v.
func (s *Store) SaveSection(name string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw := s.section(name)
	if raw == nil {
		return errors.New("unknown section " + name)
	}
	*raw = data
	return s.save()
}

// ServerTargets are the servers by name, with their address: a DNS record
// of a connector may point at one by name.
func (s *Store) ServerTargets() map[string]string {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := map[string]string{}
	for _, srv := range s.data.Servers {
		if srv.IP != nil && *srv.IP != "" {
			out[srv.Name] = *srv.IP
		}
	}
	return out
}

func itoa(i int) string { return strconv.Itoa(i) }

// MigrateLegacy moves the tokens the Electron app encrypted into the
// Keychain (and cipi-cli's profiles). decrypt turns a stored value back into
// the token; a token it cannot read is left for the user to paste again.
// It returns the names moved and those left.
func (s *Store) MigrateLegacy(decrypt func(stored string) (string, error)) (moved, left []string) {
	s.mu.Lock()
	var pending []*Server
	for _, srv := range s.data.Servers {
		if srv.TokenRef != "keychain" && srv.Token != nil && *srv.Token != "" {
			cp := *srv
			pending = append(pending, &cp)
		}
	}
	s.mu.Unlock()

	for _, srv := range pending {
		token, err := decrypt(*srv.Token)
		if err == nil && token != "" {
			err = s.vault.Save(srv.Name, srv.URL, token)
		}
		s.mu.Lock()
		live := s.find(srv.ID)
		if live != nil {
			if err == nil {
				live.Token = nil
				live.TokenRef = "keychain"
				s.tokens[live.Name] = token
				moved = append(moved, live.Name)
			} else {
				msg := "The API token of the previous version could not be read — edit the connection and paste it again."
				live.LastError = &msg
				left = append(left, live.Name)
			}
			_ = s.save()
		}
		s.mu.Unlock()
	}
	return moved, left
}
