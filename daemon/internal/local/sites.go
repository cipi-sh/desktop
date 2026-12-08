package local

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	pl "github.com/cipi-sh/cli/pkg/local"
)

// Sites: the folders served on <name>.<tld> — linked one by one, or every
// folder of a parked directory.

// SiteConfig is what is kept of a site the user touched.
type SiteConfig struct {
	Name    string      `json:"name"`
	Path    string      `json:"path"`
	PHP     string      `json:"php,omitempty"`     // a pin
	Secure  *bool       `json:"secure,omitempty"`  // default true
	Runtime string      `json:"runtime,omitempty"` // fpm (default) or octane
	Cipi    *pl.Binding `json:"cipi,omitempty"`
	// Parked: settings of a folder of a parked directory, not a link.
	Parked bool `json:"parked,omitempty"`
}

// State is the local environment as kept in cipi-desktop.json ("local").
type State struct {
	TLD        string       `json:"tld"`
	DefaultPHP string       `json:"default_php"`
	Sites      []SiteConfig `json:"sites"`
	Parked     []string     `json:"parked"`
	Services   []string     `json:"services"` // started with the environment
	SetupDone  bool         `json:"setup_done"`
}

var nameRe = regexp.MustCompile(`[^a-z0-9-]+`)

// SiteName turns a folder name into a host label.
func SiteName(folder string) string {
	n := nameRe.ReplaceAllString(strings.ToLower(folder), "-")
	return strings.Trim(n, "-")
}

// DetectKind tells the app type of a folder, with Cipi's names.
func DetectKind(dir string) string {
	has := func(p string) bool { _, err := os.Stat(filepath.Join(dir, p)); return err == nil }
	switch {
	case has("artisan"):
		return "laravel"
	case has("bin/console") && has("public/index.php"):
		return "symfony"
	case has("wp-config.php") || has("wp-load.php") || has("wp-config-sample.php"):
		return "wordpress"
	case has("public/index.php") || has("index.php"):
		return "php"
	case has("package.json"):
		return "node"
	default:
		return "static"
	}
}

// DocRoot is the folder nginx serves for a kind.
func DocRoot(dir, kind string) string {
	switch kind {
	case "laravel", "symfony":
		return filepath.Join(dir, "public")
	case "php":
		if _, err := os.Stat(filepath.Join(dir, "public", "index.php")); err == nil {
			return filepath.Join(dir, "public")
		}
	case "static", "node":
		for _, d := range []string{"dist", "build", "public"} {
			if _, err := os.Stat(filepath.Join(dir, d, "index.html")); err == nil {
				return filepath.Join(dir, d)
			}
		}
	}
	return dir
}

// ResolvePHP says which PHP a site runs and why: a pin, cipi.yml (app.php),
// .php-version, or the default.
func ResolvePHP(cfg SiteConfig, yml CipiYml, def string) (version, from string) {
	switch {
	case cfg.PHP != "":
		return cfg.PHP, "pinned"
	case yml.PHP != "":
		return yml.PHP, "cipi.yml"
	}
	if data, err := os.ReadFile(filepath.Join(cfg.Path, ".php-version")); err == nil {
		v := strings.TrimSpace(string(data))
		if parts := strings.Split(v, "."); len(parts) >= 2 {
			return parts[0] + "." + parts[1], ".php-version"
		}
	}
	return def, "default"
}

// Discover lists every site: the linked ones, then the folders of the parked
// directories that no link has taken.
func Discover(st State) []SiteConfig {
	out := []SiteConfig{}
	taken := map[string]bool{}
	settings := map[string]SiteConfig{}
	for _, s := range st.Sites {
		if s.Parked {
			settings[s.Path] = s
			continue
		}
		out = append(out, s)
		taken[s.Name] = true
	}
	for _, dir := range st.Parked {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() || strings.HasPrefix(e.Name(), ".") {
				continue
			}
			name := SiteName(e.Name())
			if name == "" || taken[name] {
				continue
			}
			path := filepath.Join(dir, e.Name())
			cfg := SiteConfig{Name: name, Path: path, Parked: true}
			if s, ok := settings[path]; ok {
				cfg = s
				cfg.Name = name
			}
			out = append(out, cfg)
			taken[name] = true
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// Describe turns a site's settings into what the API answers.
func Describe(cfg SiteConfig, st State) pl.Site {
	kind := DetectKind(cfg.Path)
	yml := ReadCipiYml(cfg.Path, "")
	php, from := "", ""
	if kind != "static" && kind != "node" {
		php, from = ResolvePHP(cfg, yml, st.DefaultPHP)
	}
	secure := cfg.Secure == nil || *cfg.Secure
	runtime := cfg.Runtime
	if runtime == "" {
		runtime = "fpm"
	}
	var workers []string
	if yml.Horizon {
		workers = append(workers, "horizon")
	}
	if yml.Reverb {
		workers = append(workers, "reverb")
	}
	if yml.Schedule {
		workers = append(workers, "schedule")
	}
	var aliases []string
	for _, a := range yml.Aliases {
		// www.shop.example.com → www.shop.test: an alias keeps its first label.
		if label := strings.SplitN(a, ".", 2)[0]; label != "" && label != cfg.Name {
			aliases = append(aliases, label+"."+cfg.Name+"."+st.TLD)
		}
	}
	return pl.Site{Name: cfg.Name, Domain: cfg.Name + "." + st.TLD, Aliases: aliases, Path: cfg.Path, Kind: kind, PHP: php, PHPFrom: from,
		Runtime: runtime, Secure: secure, Parked: cfg.Parked, Workers: workers, Cipi: cfg.Cipi}
}
