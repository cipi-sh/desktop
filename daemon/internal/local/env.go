package local

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	pl "github.com/cipi-sh/cli/pkg/local"
)

// StateStore keeps the environment's settings (cipi-desktop.json, "local").
type StateStore interface {
	Section(name string, v any) error
	SaveSection(name string, v any) error
}

// Dump is one dump() of a site.
type Dump struct {
	ID      int     `json:"id"`
	Type    string  `json:"type"`
	Site    string  `json:"site"`
	Request string  `json:"request"`
	URL     string  `json:"url"`
	Label   *string `json:"label"`
	HTML    string  `json:"html"`
	Text    string  `json:"text"`
	File    string  `json:"file"`
	Line    int     `json:"line"`
	Time    float64 `json:"time"`
}

// Env is the local environment.
type Env struct {
	Store    StateStore
	Paths    Paths
	Runtimes *Runtimes
	Sup      *Supervisor
	Mail     *Mailbox
	Emit     func(event string, payload any)
	Version  string
	// Socket is cipid's socket: the collector sends dumps to it.
	Socket string
	// Ports of nginx (80 and 443 on a Mac; tests use others).
	HTTPPort, HTTPSPort int
	// Platform does what needs the Mac itself (resolver, trust, volume).
	Platform Platform

	mu      sync.Mutex
	state   State
	ca      *CA
	dumps   []Dump
	dumpSeq int
	dnsErr  string
	mailErr string
}

// Platform is the part of the setup that is macOS's.
type Platform interface {
	// Setup puts in place what is missing: the resolver of the TLD (an
	// administrator password), the trust of the CA (confirmed in a dialog of
	// macOS) and the case-sensitive volume.
	Setup(tld string, caFile string, dataDir string) error
	// Checks says what is in place.
	Checks(tld string, caFile string, dataDir string) (dns, ca, volume pl.Check)
	// Mount attaches the data volume at start.
	Mount(dataDir string) error
}

func (e *Env) emit(event string, payload any) {
	if e.Emit != nil {
		e.Emit(event, payload)
	}
}

func (e *Env) load() {
	var st State
	_ = e.Store.Section("local", &st)
	if st.TLD == "" {
		st.TLD = "test"
	}
	if st.DefaultPHP == "" {
		st.DefaultPHP = "8.6"
		if m, err := e.Runtimes.Manifest(); err == nil && m.Defaults["php"] != "" {
			st.DefaultPHP = m.Defaults["php"]
		}
	}
	if st.Sites == nil {
		st.Sites = []SiteConfig{}
	}
	if st.Parked == nil {
		st.Parked = []string{}
	}
	e.state = st
}

func (e *Env) save() error { return e.Store.SaveSection("local", e.state) }

// Start brings the environment up: folders, CA, DNS, mail catcher, then
// nginx, PHP-FPM and the services as configured.
func (e *Env) Start() error {
	e.mu.Lock()
	e.load()
	e.mu.Unlock()
	if e.Platform != nil {
		_ = e.Platform.Mount(e.Paths.Data)
	}
	if err := e.Paths.Make(); err != nil {
		return err
	}
	ca, err := LoadOrCreateCA(filepath.Join(e.Paths.Root, "ca"), e.state.TLD)
	if err != nil {
		return err
	}
	e.ca = ca
	if err := os.WriteFile(e.Paths.Collect, []byte(fmt.Sprintf(CollectorPHP, e.Socket)), 0o644); err != nil {
		return err
	}
	if conn, err := net.ListenPacket("udp", fmt.Sprintf("127.0.0.1:%d", DNSPort)); err == nil {
		go ServeDNS(conn, e.state.TLD)
	} else {
		e.dnsErr = err.Error()
	}
	if ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", MailPort)); err == nil {
		go e.Mail.ServeSMTP(ln)
	} else {
		e.mailErr = err.Error()
	}
	return e.Apply()
}

// Stop ends every process of the environment.
func (e *Env) Stop() { e.Sup.StopAll() }

func (e *Env) sites() []pl.Site {
	var out []pl.Site
	for _, cfg := range Discover(e.state) {
		out = append(out, Describe(cfg, e.state))
	}
	return out
}

// Apply writes the configuration from the sites and (re)starts what it needs.
func (e *Env) Apply() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	sites := e.sites()
	nginxRoot := e.Runtimes.Path("nginx", "1.29")
	if v := e.Runtimes.InstalledSeries("nginx"); len(v) > 0 {
		nginxRoot = e.Runtimes.Path("nginx", v[0])
	}

	// Sites.
	siteDir := filepath.Join(e.Paths.Conf, "sites")
	old, _ := filepath.Glob(filepath.Join(siteDir, "*.conf"))
	for _, f := range old {
		_ = os.Remove(f)
	}
	versions := map[string]bool{}
	var problems []string
	for _, s := range sites {
		names := []string{s.Domain, "*." + s.Domain}
		names = append(names, s.Aliases...)
		cert, key, err := e.ca.SiteCert(e.Paths.Certs, s.Name, names)
		if err != nil {
			problems = append(problems, s.Name+": "+err.Error())
			continue
		}
		if s.PHP != "" {
			versions[s.PHP] = true
		}
		conf := SiteConf(e.Paths, s, ReadCipiYml(s.Path, ""), cert, key, e.HTTPPort, e.HTTPSPort, 0)
		_ = os.WriteFile(filepath.Join(siteDir, s.Name+".conf"), []byte(conf), 0o600)
	}
	_ = os.WriteFile(filepath.Join(e.Paths.Conf, "nginx.conf"), []byte(NginxConf(e.Paths, nginxRoot, e.HTTPPort, e.HTTPSPort)), 0o600)

	// PHP-FPM: one per version in use, if installed.
	for v := range versions {
		if _, ok := e.Runtimes.Installed("php", v); !ok {
			problems = append(problems, "PHP "+v+" is not installed")
			continue
		}
		root := e.Runtimes.Path("php", v)
		confFile := filepath.Join(e.Paths.Conf, "php-fpm-"+v+".conf")
		_ = os.WriteFile(confFile, []byte(FPMConf(e.Paths, v, root)), 0o600)
		_ = e.Sup.Start(&Proc{Name: "php-" + v, Cmd: []string{filepath.Join(root, "sbin", "php-fpm"), "--nodaemonize", "--fpm-config", confFile, "-n"}, Log: filepath.Join(e.Paths.Logs, "php-fpm-"+v+".out")})
	}
	for _, n := range e.Sup.Names() {
		if strings.HasPrefix(n, "php-") && !versions[strings.TrimPrefix(n, "php-")] {
			go e.Sup.Stop(n)
		}
	}

	// nginx: started once, reloaded after.
	if _, ok := e.Runtimes.Installed("nginx", filepath.Base(nginxRoot)); ok {
		if p := e.Sup.Get("nginx"); p != nil && p.Running() {
			e.Sup.Signal("nginx", syscall.SIGHUP)
		} else {
			_ = e.Sup.Start(&Proc{Name: "nginx", Cmd: []string{filepath.Join(nginxRoot, "sbin", "nginx"), "-c", filepath.Join(e.Paths.Conf, "nginx.conf"), "-p", e.Paths.Root, "-g", "daemon off;"}, Log: filepath.Join(e.Paths.Logs, "nginx.out")})
		}
	}

	// Services the user started stay started.
	for _, name := range e.state.Services {
		_ = e.startService(name)
	}
	e.emit("local:changed", map[string]any{"problems": problems})
	return nil
}

func (e *Env) serviceRuntime(spec ServiceSpec) (string, string, error) {
	series := e.Runtimes.InstalledSeries(spec.Runtime)
	if len(series) == 0 {
		return "", "", fmt.Errorf("%s is not installed — install it under Local → Runtimes", spec.Runtime)
	}
	return e.Runtimes.Path(spec.Runtime, series[0]), series[0], nil
}

// startService prepares and starts a service; the caller holds the lock.
func (e *Env) startService(name string) error {
	spec, ok := SpecOf(name)
	if !ok {
		return fmt.Errorf("unknown service %q", name)
	}
	rt, _, err := e.serviceRuntime(spec)
	if err != nil {
		return err
	}
	if err := Prepare(spec, rt, e.Paths); err != nil {
		return err
	}
	return e.Sup.Start(&Proc{Name: name, Cmd: Command(spec, rt, e.Paths), Dir: rt, Log: filepath.Join(e.Paths.Logs, name+".out")})
}

// Status is GET /v1/status.
func (e *Env) Status() pl.Status {
	e.mu.Lock()
	defer e.mu.Unlock()
	st := pl.Status{APIVersion: pl.APIVersion, Version: e.Version, TLD: e.state.TLD, Sites: len(Discover(e.state))}
	st.PHP = pl.PHPState{Default: e.state.DefaultPHP, Installed: nonNil(e.Runtimes.InstalledSeries("php")), Available: nonNil(e.Runtimes.Available("php"))}
	caFile := filepath.Join(e.Paths.Root, "ca", "ca.pem")
	if e.Platform != nil {
		st.DNS, st.CA, st.DataVolume = e.Platform.Checks(e.state.TLD, caFile, e.Paths.Data)
	}
	if e.dnsErr != "" {
		st.DNS = pl.Check{OK: false, Detail: "port " + fmt.Sprint(DNSPort) + ": " + e.dnsErr}
	}
	switch p := e.Sup.Get("nginx"); {
	case p != nil && p.Running():
		st.Proxy = pl.Check{OK: true, Detail: fmt.Sprintf("nginx on %d/%d", e.HTTPPort, e.HTTPSPort)}
	case len(e.Runtimes.InstalledSeries("nginx")) == 0:
		st.Proxy = pl.Check{OK: false, Detail: "nginx is not installed"}
	case p != nil:
		st.Proxy = pl.Check{OK: false, Detail: "nginx stopped: " + p.LastError() + " — see " + filepath.Join(e.Paths.Logs, "nginx-error.log")}
	default:
		st.Proxy = pl.Check{OK: false, Detail: "nginx is not running"}
	}
	st.Services = e.services()
	return st
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func (e *Env) services() []pl.Service {
	out := []pl.Service{}
	m, _ := e.Runtimes.Manifest()
	for _, spec := range Services {
		svc := pl.Service{Name: spec.Name, Port: spec.Port}
		if series := e.Runtimes.InstalledSeries(spec.Runtime); len(series) > 0 {
			svc.Version, _ = e.Runtimes.Installed(spec.Runtime, series[0])
		}
		if p := e.Sup.Get(spec.Name); p != nil {
			svc.Running = p.Running()
		}
		if m != nil {
			svc.Matches = m.Defaults[spec.Runtime]
		}
		out = append(out, svc)
	}
	out = append(out, pl.Service{Name: "mail", Version: "catcher", Running: e.mailErr == "", Port: MailPort})
	return out
}

// ── Changes ──────────────────────────────────────────────────────────────

func (e *Env) findSite(name string) (pl.Site, bool) {
	for _, s := range e.sites() {
		if s.Name == name {
			return s, true
		}
	}
	return pl.Site{}, false
}

func (e *Env) siteAt(dir string) (pl.Site, bool) {
	dir, _ = filepath.Abs(dir)
	var best pl.Site
	found := false
	for _, s := range e.sites() {
		if dir == s.Path || strings.HasPrefix(dir, s.Path+string(os.PathSeparator)) {
			if !found || len(s.Path) > len(best.Path) {
				best, found = s, true
			}
		}
	}
	return best, found
}

// Link serves a folder on <name>.<tld>.
func (e *Env) Link(path, name string) (pl.Site, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return pl.Site{}, err
	}
	if info, err := os.Stat(abs); err != nil || !info.IsDir() {
		return pl.Site{}, fmt.Errorf("%s is not a folder", abs)
	}
	if name == "" {
		name = SiteName(filepath.Base(abs))
	}
	name = SiteName(name)
	if name == "" {
		return pl.Site{}, errors.New("choose a name with letters or digits")
	}
	e.mu.Lock()
	for _, s := range e.state.Sites {
		if s.Name == name && !s.Parked && s.Path != abs {
			e.mu.Unlock()
			return pl.Site{}, fmt.Errorf("%s.%s already serves %s", name, e.state.TLD, s.Path)
		}
	}
	kept := e.state.Sites[:0]
	for _, s := range e.state.Sites {
		if s.Path != abs && s.Name != name {
			kept = append(kept, s)
		}
	}
	e.state.Sites = append(kept, SiteConfig{Name: name, Path: abs})
	err = e.save()
	e.mu.Unlock()
	if err != nil {
		return pl.Site{}, err
	}
	if err := e.Apply(); err != nil {
		return pl.Site{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	s, _ := e.findSite(name)
	return s, nil
}

// Unlink stops serving a site (a parked folder is hidden by being forgotten instead).
func (e *Env) Unlink(name string) error {
	e.mu.Lock()
	s, ok := e.findSite(name)
	if !ok {
		e.mu.Unlock()
		return fmt.Errorf("no site %q", name)
	}
	if s.Parked {
		e.mu.Unlock()
		return fmt.Errorf("%s comes from a parked directory: forget the directory, or move the folder", name)
	}
	kept := e.state.Sites[:0]
	for _, c := range e.state.Sites {
		if c.Name != name || c.Parked {
			kept = append(kept, c)
		}
	}
	e.state.Sites = kept
	err := e.save()
	e.mu.Unlock()
	if err != nil {
		return err
	}
	return e.Apply()
}

// Update changes a site's settings (a parked folder gets settings of its own).
func (e *Env) Update(name string, u pl.SiteUpdate) (pl.Site, error) {
	e.mu.Lock()
	var cfg *SiteConfig
	for _, c := range Discover(e.state) {
		if c.Name == name {
			c := c
			cfg = &c
		}
	}
	if cfg == nil {
		e.mu.Unlock()
		return pl.Site{}, fmt.Errorf("no site %q", name)
	}
	if u.PHP != nil {
		v := strings.TrimSpace(*u.PHP)
		if v == "auto" || v == "" {
			cfg.PHP = ""
		} else {
			if _, ok := e.Runtimes.Installed("php", v); !ok && !contains(e.Runtimes.Available("php"), v) {
				e.mu.Unlock()
				return pl.Site{}, fmt.Errorf("PHP %s is not a version of the local environment (%s)", v, strings.Join(e.Runtimes.Available("php"), ", "))
			}
			cfg.PHP = v
		}
	}
	if u.Secure != nil {
		v := *u.Secure
		cfg.Secure = &v
	}
	if u.Runtime != nil {
		cfg.Runtime = *u.Runtime
	}
	if u.Cipi != nil {
		cfg.Cipi = u.Cipi
	}
	if u.Unbind {
		cfg.Cipi = nil
	}
	replaced := false
	for i, c := range e.state.Sites {
		if (cfg.Parked && c.Parked && c.Path == cfg.Path) || (!cfg.Parked && !c.Parked && c.Name == name) {
			e.state.Sites[i] = *cfg
			replaced = true
		}
	}
	if !replaced {
		e.state.Sites = append(e.state.Sites, *cfg)
	}
	err := e.save()
	e.mu.Unlock()
	if err != nil {
		return pl.Site{}, err
	}
	// A PHP version not installed yet is installed now.
	if u.PHP != nil && cfg.PHP != "" {
		if err := e.Runtimes.Install("php", cfg.PHP); err != nil {
			return pl.Site{}, err
		}
	}
	if err := e.Apply(); err != nil {
		return pl.Site{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	s, _ := e.findSite(name)
	return s, nil
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// Park serves every folder of a directory.
func (e *Env) Park(dir string) error {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	if info, err := os.Stat(abs); err != nil || !info.IsDir() {
		return fmt.Errorf("%s is not a folder", abs)
	}
	e.mu.Lock()
	if !contains(e.state.Parked, abs) {
		e.state.Parked = append(e.state.Parked, abs)
		sort.Strings(e.state.Parked)
	}
	err = e.save()
	e.mu.Unlock()
	if err != nil {
		return err
	}
	return e.Apply()
}

// Forget stops serving a parked directory.
func (e *Env) Forget(dir string) error {
	abs, _ := filepath.Abs(dir)
	e.mu.Lock()
	kept := e.state.Parked[:0]
	for _, p := range e.state.Parked {
		if p != abs {
			kept = append(kept, p)
		}
	}
	e.state.Parked = kept
	err := e.save()
	e.mu.Unlock()
	if err != nil {
		return err
	}
	return e.Apply()
}

// UsePHP sets the default PHP, installing it first.
func (e *Env) UsePHP(v string) (pl.PHPState, error) {
	if err := e.Runtimes.Install("php", v); err != nil {
		return pl.PHPState{}, err
	}
	e.mu.Lock()
	e.state.DefaultPHP = v
	err := e.save()
	e.mu.Unlock()
	if err != nil {
		return pl.PHPState{}, err
	}
	if err := e.Apply(); err != nil {
		return pl.PHPState{}, err
	}
	return e.Status().PHP, nil
}

// ServiceAction starts, stops or restarts a service; started ones start again with the environment.
func (e *Env) ServiceAction(name, action string) (pl.Service, error) {
	if name == "mail" {
		return pl.Service{}, errors.New("the mail catcher always runs")
	}
	spec, ok := SpecOf(name)
	if !ok {
		return pl.Service{}, fmt.Errorf("unknown service %q (%s)", name, "mariadb, mysql, pgsql, valkey")
	}
	if action == "start" || action == "restart" {
		if len(e.Runtimes.InstalledSeries(spec.Runtime)) == 0 {
			m, _ := e.Runtimes.Manifest()
			series := ""
			if m != nil {
				series = m.Defaults[spec.Runtime]
			}
			if err := e.Runtimes.Install(spec.Runtime, series); err != nil {
				return pl.Service{}, err
			}
		}
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	switch action {
	case "start":
		if err := e.startService(name); err != nil {
			return pl.Service{}, err
		}
		if !contains(e.state.Services, name) {
			e.state.Services = append(e.state.Services, name)
		}
	case "stop":
		e.Sup.Stop(name)
		kept := e.state.Services[:0]
		for _, s := range e.state.Services {
			if s != name {
				kept = append(kept, s)
			}
		}
		e.state.Services = kept
	case "restart":
		e.Sup.Stop(name)
		if err := e.startService(name); err != nil {
			return pl.Service{}, err
		}
	default:
		return pl.Service{}, fmt.Errorf("unknown action %q", action)
	}
	_ = e.save()
	time.Sleep(300 * time.Millisecond)
	for _, s := range e.services() {
		if s.Name == name {
			return s, nil
		}
	}
	return pl.Service{Name: name}, nil
}

// CreateDatabase makes a database on a running engine.
func (e *Env) CreateDatabase(engine, name string) (pl.Database, error) {
	if engine == "" {
		engine = "mariadb"
	}
	spec, ok := SpecOf(engine)
	if !ok || engine == "valkey" {
		return pl.Database{}, fmt.Errorf("unknown engine %q (mariadb, mysql, pgsql)", engine)
	}
	if p := e.Sup.Get(engine); p == nil || !p.Running() {
		if _, err := e.ServiceAction(engine, "start"); err != nil {
			return pl.Database{}, err
		}
		time.Sleep(2 * time.Second)
	}
	rt, _, err := e.serviceRuntime(spec)
	if err != nil {
		return pl.Database{}, err
	}
	if err := CreateDatabase(spec, rt, e.Paths, name); err != nil {
		return pl.Database{}, err
	}
	user := "root"
	if engine == "pgsql" {
		user = "postgres"
	}
	return pl.Database{Engine: engine, Name: name, User: user, Password: "", Host: "127.0.0.1", Port: spec.Port}, nil
}

// ── Dumps, logs ──────────────────────────────────────────────────────────

func (e *Env) addDump(d Dump) {
	e.mu.Lock()
	e.dumpSeq++
	d.ID = e.dumpSeq
	e.dumps = append(e.dumps, d)
	if len(e.dumps) > 300 {
		e.dumps = e.dumps[len(e.dumps)-300:]
	}
	e.mu.Unlock()
	e.emit("local:dump", d)
}

// Dumps of a site ("" = all), newest first.
func (e *Env) Dumps(site string) []Dump {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := []Dump{}
	for i := len(e.dumps) - 1; i >= 0; i-- {
		if site == "" || e.dumps[i].Site == site {
			out = append(out, e.dumps[i])
		}
	}
	return out
}

// Logs reads the last lines of a site's log: laravel (storage/logs), nginx, php.
func (e *Env) Logs(name, kind string, lines int) ([]string, string, error) {
	e.mu.Lock()
	s, ok := e.findSite(name)
	e.mu.Unlock()
	if !ok {
		return nil, "", fmt.Errorf("no site %q", name)
	}
	var file string
	switch kind {
	case "nginx":
		file = filepath.Join(e.Paths.Logs, name+"-error.log")
	case "php":
		file = filepath.Join(e.Paths.Logs, "php-"+s.PHP+".log")
	default:
		file = newestLog(filepath.Join(s.Path, "storage", "logs"))
		if s.Kind == "symfony" {
			file = newestLog(filepath.Join(s.Path, "var", "log"))
		}
	}
	if file == "" {
		return []string{}, "", nil
	}
	out, err := tail(file, lines)
	return out, file, err
}

func newestLog(dir string) string {
	entries, _ := os.ReadDir(dir)
	var best string
	var bestTime time.Time
	for _, e := range entries {
		if !strings.HasSuffix(e.Name(), ".log") {
			continue
		}
		if info, err := e.Info(); err == nil && info.ModTime().After(bestTime) {
			best, bestTime = filepath.Join(dir, e.Name()), info.ModTime()
		}
	}
	return best
}

func tail(file string, n int) ([]string, error) {
	f, err := os.Open(file)
	if err != nil {
		if os.IsNotExist(err) {
			return []string{}, nil
		}
		return nil, err
	}
	defer f.Close()
	if info, err := f.Stat(); err == nil && info.Size() > 2<<20 {
		_, _ = f.Seek(info.Size()-2<<20, io.SeekStart)
	}
	var lines []string
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	for sc.Scan() {
		lines = append(lines, sc.Text())
		if len(lines) > n {
			lines = lines[1:]
		}
	}
	return lines, sc.Err()
}

// EnvCheck compares env.required of cipi.yml with the site's .env.
func (e *Env) EnvCheck(name string) (map[string]any, error) {
	e.mu.Lock()
	s, ok := e.findSite(name)
	e.mu.Unlock()
	if !ok {
		return nil, fmt.Errorf("no site %q", name)
	}
	yml := ReadCipiYml(s.Path, "")
	keys := map[string]bool{}
	if data, err := os.ReadFile(filepath.Join(s.Path, ".env")); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			if k, v, ok := strings.Cut(line, "="); ok && strings.TrimSpace(v) != "" {
				keys[strings.TrimSpace(strings.TrimPrefix(k, "export "))] = true
			}
		}
	}
	var missing []string
	for _, k := range yml.Required {
		if !keys[k] {
			missing = append(missing, k)
		}
	}
	return map[string]any{"cipi_yml": yml, "missing_locally": nonNil(missing)}, nil
}

// ── HTTP: the socket API (pkg/local) ─────────────────────────────────────

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, pl.Error{Message: err.Error()})
}

// Handler serves /v1/.
func (e *Env) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/status", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, e.Status()) })
	mux.HandleFunc("GET /v1/sites", func(w http.ResponseWriter, r *http.Request) {
		e.mu.Lock()
		s := e.sites()
		e.mu.Unlock()
		if s == nil {
			s = []pl.Site{}
		}
		writeJSON(w, 200, s)
	})
	mux.HandleFunc("GET /v1/sites/at", func(w http.ResponseWriter, r *http.Request) {
		e.mu.Lock()
		s, ok := e.siteAt(r.URL.Query().Get("path"))
		e.mu.Unlock()
		if !ok {
			fail(w, 404, errors.New("this folder is not a site: 'cipi-cli local link' serves it"))
			return
		}
		writeJSON(w, 200, s)
	})
	mux.HandleFunc("GET /v1/sites/{name}", func(w http.ResponseWriter, r *http.Request) {
		e.mu.Lock()
		s, ok := e.findSite(r.PathValue("name"))
		e.mu.Unlock()
		if !ok {
			fail(w, 404, fmt.Errorf("no site %q", r.PathValue("name")))
			return
		}
		writeJSON(w, 200, s)
	})
	mux.HandleFunc("POST /v1/sites", func(w http.ResponseWriter, r *http.Request) {
		var req pl.LinkRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Path == "" {
			fail(w, 422, errors.New("path is required"))
			return
		}
		s, err := e.Link(req.Path, req.Name)
		if err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, s)
	})
	mux.HandleFunc("PATCH /v1/sites/{name}", func(w http.ResponseWriter, r *http.Request) {
		var u pl.SiteUpdate
		if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
			fail(w, 422, err)
			return
		}
		s, err := e.Update(r.PathValue("name"), u)
		if err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, s)
	})
	mux.HandleFunc("DELETE /v1/sites/{name}", func(w http.ResponseWriter, r *http.Request) {
		if err := e.Unlink(r.PathValue("name")); err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /v1/parked", func(w http.ResponseWriter, r *http.Request) {
		e.mu.Lock()
		p := append([]string{}, e.state.Parked...)
		e.mu.Unlock()
		writeJSON(w, 200, p)
	})
	mux.HandleFunc("POST /v1/parked", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Path string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		if err := e.Park(body.Path); err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})
	mux.HandleFunc("DELETE /v1/parked", func(w http.ResponseWriter, r *http.Request) {
		if err := e.Forget(r.URL.Query().Get("path")); err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /v1/php", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, e.Status().PHP) })
	mux.HandleFunc("PUT /v1/php/default", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Version string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		p, err := e.UsePHP(body.Version)
		if err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, p)
	})
	mux.HandleFunc("GET /v1/services", func(w http.ResponseWriter, r *http.Request) {
		e.mu.Lock()
		s := e.services()
		e.mu.Unlock()
		writeJSON(w, 200, s)
	})
	mux.HandleFunc("POST /v1/services/{name}/{action}", func(w http.ResponseWriter, r *http.Request) {
		s, err := e.ServiceAction(r.PathValue("name"), r.PathValue("action"))
		if err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, s)
	})
	mux.HandleFunc("POST /v1/databases", func(w http.ResponseWriter, r *http.Request) {
		var body pl.Database
		_ = json.NewDecoder(r.Body).Decode(&body)
		d, err := e.CreateDatabase(body.Engine, body.Name)
		if err != nil {
			fail(w, 422, err)
			return
		}
		writeJSON(w, 200, d)
	})
	mux.HandleFunc("POST /v1/dumps", func(w http.ResponseWriter, r *http.Request) {
		var d Dump
		if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&d); err == nil {
			e.addDump(d)
		}
		w.WriteHeader(204)
	})
	return mux
}

// SitesList is every site, as the API answers.
func (e *Env) SitesList() ([]pl.Site, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.sites(), nil
}
