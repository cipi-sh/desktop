package local

import (
	"archive/tar"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Runtimes of the local environment (PHP, MariaDB, nginx…), installed on
// demand from the archives the Runtimes workflow publishes, each checked
// against the SHA-256 of the manifest before it is unpacked.

// Entry is one archive of the manifest.
type Entry struct {
	Version string `json:"version"`
	File    string `json:"file"`
	SHA256  string `json:"sha256"`
}

// Manifest lists what can be installed.
type Manifest struct {
	Schema    int                         `json:"schema"`
	Platform  string                      `json:"platform"`
	BaseURL   string                      `json:"base_url"`
	Matches   string                      `json:"matches"`
	Published *string                     `json:"published"`
	Runtimes  map[string]map[string]Entry `json:"runtimes"`
	Defaults  map[string]string           `json:"defaults"`
}

// ErrNotPublished means the Runtimes workflow has not published this archive yet.
var ErrNotPublished = errors.New("this runtime is not published yet: run the Runtimes workflow of cipi-sh/desktop once")

// Runtimes installs and finds runtimes under Dir.
type Runtimes struct {
	Dir     string
	Bundled string // the manifest inside the app
	HTTP    *http.Client
	// Progress is told how a download goes.
	Progress func(name, series string, done, total int64)

	mu        sync.Mutex
	manifest  *Manifest
	installMu sync.Mutex
}

func readManifest(path string) (*Manifest, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var m Manifest
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, err
	}
	return &m, nil
}

// Manifest is the newest known: the published one once fetched, else the bundled one.
func (r *Runtimes) Manifest() (*Manifest, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.manifest != nil {
		return r.manifest, nil
	}
	if m, err := readManifest(filepath.Join(r.Dir, "manifest.json")); err == nil {
		r.manifest = m
		return m, nil
	}
	m, err := readManifest(r.Bundled)
	if err != nil {
		return nil, fmt.Errorf("no runtime manifest: %w", err)
	}
	r.manifest = m
	return m, nil
}

// Refresh fetches the published manifest.
func (r *Runtimes) Refresh() (*Manifest, error) {
	m, err := r.Manifest()
	if err != nil {
		return nil, err
	}
	client := r.HTTP
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	resp, err := client.Get(strings.TrimRight(m.BaseURL, "/") + "/manifest.json")
	if err != nil {
		return m, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return m, fmt.Errorf("the published manifest answered %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return m, err
	}
	var fresh Manifest
	if err := json.Unmarshal(data, &fresh); err != nil || fresh.Runtimes == nil {
		return m, errors.New("the published manifest is not valid")
	}
	if err := os.MkdirAll(r.Dir, 0o755); err == nil {
		_ = os.WriteFile(filepath.Join(r.Dir, "manifest.json"), data, 0o644)
	}
	r.mu.Lock()
	r.manifest = &fresh
	r.mu.Unlock()
	return &fresh, nil
}

// Path is where a series is (or would be) installed.
func (r *Runtimes) Path(name, series string) string {
	return filepath.Join(r.Dir, name, series)
}

// Installed returns the exact version of an installed series.
func (r *Runtimes) Installed(name, series string) (string, bool) {
	data, err := os.ReadFile(filepath.Join(r.Path(name, series), "VERSION"))
	if err != nil {
		return "", false
	}
	return strings.TrimSpace(string(data)), true
}

// InstalledSeries lists the installed series of a runtime, newest first.
func (r *Runtimes) InstalledSeries(name string) []string {
	entries, _ := os.ReadDir(filepath.Join(r.Dir, name))
	var out []string
	for _, e := range entries {
		if _, ok := r.Installed(name, e.Name()); ok {
			out = append(out, e.Name())
		}
	}
	sortVersionsDesc(out)
	return out
}

// Available lists the series of the manifest, newest first.
func (r *Runtimes) Available(name string) []string {
	m, err := r.Manifest()
	if err != nil {
		return nil
	}
	var out []string
	for s := range m.Runtimes[name] {
		out = append(out, s)
	}
	sortVersionsDesc(out)
	return out
}

func sortVersionsDesc(v []string) {
	sort.Slice(v, func(i, j int) bool { return versionLess(v[j], v[i]) })
}

func versionLess(a, b string) bool {
	pa, pb := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < len(pa) || i < len(pb); i++ {
		var x, y int
		if i < len(pa) {
			fmt.Sscanf(pa[i], "%d", &x)
		}
		if i < len(pb) {
			fmt.Sscanf(pb[i], "%d", &y)
		}
		if x != y {
			return x < y
		}
	}
	return false
}

// Install downloads, checks and unpacks a series (nothing if it is there).
func (r *Runtimes) Install(name, series string) error {
	r.installMu.Lock()
	defer r.installMu.Unlock()
	if _, ok := r.Installed(name, series); ok {
		return nil
	}
	m, err := r.Manifest()
	if err != nil {
		return err
	}
	entry, ok := m.Runtimes[name][series]
	if !ok {
		return fmt.Errorf("%s %s is not a runtime of the local environment", name, series)
	}
	if entry.SHA256 == "" {
		if fresh, err := r.Refresh(); err == nil {
			entry = fresh.Runtimes[name][series]
			m = fresh
		}
	}
	if entry.SHA256 == "" {
		return ErrNotPublished
	}
	client := r.HTTP
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Minute}
	}
	resp, err := client.Get(strings.TrimRight(m.BaseURL, "/") + "/" + entry.File)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("downloading %s answered %d", entry.File, resp.StatusCode)
	}
	if err := os.MkdirAll(r.Dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(r.Dir, "download-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	hash := sha256.New()
	counter := &progressWriter{total: resp.ContentLength, report: func(done, total int64) {
		if r.Progress != nil {
			r.Progress(name, series, done, total)
		}
	}}
	if _, err := io.Copy(io.MultiWriter(tmp, hash, counter), resp.Body); err != nil {
		tmp.Close()
		return err
	}
	tmp.Close()
	if got := hex.EncodeToString(hash.Sum(nil)); got != entry.SHA256 {
		return fmt.Errorf("%s does not match its checksum (got %s): not installed", entry.File, got[:12])
	}
	dest := r.Path(name, series)
	staging := dest + ".installing"
	_ = os.RemoveAll(staging)
	f, err := os.Open(tmp.Name())
	if err != nil {
		return err
	}
	defer f.Close()
	if err := Untar(f, staging); err != nil {
		_ = os.RemoveAll(staging)
		return err
	}
	_ = os.RemoveAll(dest)
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return err
	}
	return os.Rename(staging, dest)
}

type progressWriter struct {
	done, total, last int64
	report            func(done, total int64)
}

func (p *progressWriter) Write(b []byte) (int, error) {
	p.done += int64(len(b))
	if p.done-p.last > 1<<20 || p.done == p.total {
		p.last = p.done
		p.report(p.done, p.total)
	}
	return len(b), nil
}

// Untar unpacks a .tar.gz into dest, refusing anything that would land outside it.
func Untar(r io.Reader, dest string) error {
	gz, err := gzip.NewReader(r)
	if err != nil {
		return err
	}
	tr := tar.NewReader(gz)
	root, _ := filepath.Abs(dest)
	for {
		h, err := tr.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		target := filepath.Join(root, filepath.Clean("/"+h.Name))
		if target != root && !strings.HasPrefix(target, root+string(os.PathSeparator)) {
			return fmt.Errorf("unsafe path in archive: %s", h.Name)
		}
		switch h.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
		case tar.TypeReg:
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			f, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, os.FileMode(h.Mode)&0o755|0o600)
			if err != nil {
				return err
			}
			if _, err := io.Copy(f, tr); err != nil {
				f.Close()
				return err
			}
			f.Close()
		case tar.TypeSymlink:
			linkTarget := filepath.Join(filepath.Dir(target), h.Linkname)
			if filepath.IsAbs(h.Linkname) || (linkTarget != root && !strings.HasPrefix(linkTarget, root+string(os.PathSeparator))) {
				return fmt.Errorf("unsafe link in archive: %s -> %s", h.Name, h.Linkname)
			}
			_ = os.MkdirAll(filepath.Dir(target), 0o755)
			_ = os.Remove(target)
			if err := os.Symlink(h.Linkname, target); err != nil {
				return err
			}
		}
	}
}
