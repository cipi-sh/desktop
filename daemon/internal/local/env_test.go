package local

import (
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	pl "github.com/cipi-sh/cli/pkg/local"
)

type memStore struct {
	mu sync.Mutex
	m  map[string][]byte
}

func (s *memStore) Section(n string, v any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if d, ok := s.m[n]; ok {
		return json.Unmarshal(d, v)
	}
	return nil
}
func (s *memStore) SaveSection(n string, v any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, err := json.Marshal(v)
	s.m[n] = d
	return err
}

func newEnv(t *testing.T) (*Env, *pl.Client, string) {
	root := t.TempDir()
	manifest := filepath.Join(root, "bundled.json")
	os.WriteFile(manifest, []byte(`{"schema":1,"base_url":"http://127.0.0.1:1","runtimes":{"php":{"8.6":{"file":"php-8.6.tgz"},"8.5":{"file":"php-8.5.tgz"}}},"defaults":{"php":"8.6"}}`), 0o644)
	// PHP 8.5 "installed": a VERSION file is what makes a runtime installed.
	os.MkdirAll(filepath.Join(root, "runtimes", "php", "8.5"), 0o755)
	os.WriteFile(filepath.Join(root, "runtimes", "php", "8.5", "VERSION"), []byte("8.5.4\n"), 0o644)
	sock := filepath.Join(root, "cipid.sock")
	e := &Env{Store: &memStore{m: map[string][]byte{}}, Paths: NewPaths(filepath.Join(root, "local"), filepath.Join(root, "data")),
		Runtimes: &Runtimes{Dir: filepath.Join(root, "runtimes"), Bundled: manifest}, Sup: NewSupervisor(), Mail: &Mailbox{},
		Socket: sock, HTTPPort: 8080, HTTPSPort: 8443, Platform: MacPlatform{}}
	// Start without DNS/SMTP ports: those are shared by the tests' host.
	e.load()
	e.Paths.Make()
	ca, err := LoadOrCreateCA(filepath.Join(e.Paths.Root, "ca"), "test")
	if err != nil {
		t.Fatal(err)
	}
	e.ca = ca
	ln, _ := net.Listen("unix", sock)
	srv := &http.Server{Handler: e.Handler()}
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close(); e.Stop() })
	return e, pl.NewClientFor(sock), root
}

func TestLinkParkAndConfig(t *testing.T) {
	e, c, root := newEnv(t)
	shop := filepath.Join(root, "code", "Shop App")
	os.MkdirAll(filepath.Join(shop, "public"), 0o755)
	os.WriteFile(filepath.Join(shop, "artisan"), []byte("#!/usr/bin/env php"), 0o755)
	os.WriteFile(filepath.Join(shop, "cipi.yml"), []byte("app:\n  php: \"8.5\"\n  aliases: [www.shop.example.com]\n  ini: { upload_max_filesize: 50M }\nworkers: { horizon: true }\nenv: { required: [STRIPE_KEY, APP_KEY] }\n"), 0o644)
	os.WriteFile(filepath.Join(shop, ".env"), []byte("APP_KEY=base64:x\nSTRIPE_KEY=\n"), 0o644)

	site, err := c.Link(pl.LinkRequest{Path: shop})
	if err != nil {
		t.Fatal(err)
	}
	if site.Name != "shop-app" || site.Domain != "shop-app.test" || site.Kind != "laravel" || site.PHP != "8.5" || site.PHPFrom != "cipi.yml" || !site.Secure {
		t.Fatalf("linked site: %+v", site)
	}
	if len(site.Aliases) != 1 || site.Aliases[0] != "www.shop-app.test" || site.Workers[0] != "horizon" {
		t.Fatalf("aliases and workers from cipi.yml: %+v", site)
	}
	conf, _ := os.ReadFile(filepath.Join(e.Paths.Conf, "sites", "shop-app.conf"))
	for _, want := range []string{"server_name shop-app.test *.shop-app.test www.shop-app.test;", "listen 127.0.0.1:8443 ssl;", `root "` + shop + `/public";`, "php-8.5.sock", "php-8.5-debug.sock", `fastcgi_param PHP_VALUE "upload_max_filesize=50M";`, "return 301 https://"} {
		if !strings.Contains(string(conf), want) {
			t.Errorf("site conf lacks %q", want)
		}
	}
	if _, err := os.Stat(filepath.Join(e.Paths.Certs, "shop-app.crt")); err != nil {
		t.Fatal("certificate made at link")
	}
	if fpm, err := os.ReadFile(filepath.Join(e.Paths.Conf, "php-fpm-8.5.conf")); err != nil || !strings.Contains(string(fpm), "[cipi-debug]") {
		t.Fatal("FPM conf of the version in use, with its debug pool")
	}

	// Inside a subfolder, the site is still found.
	at, err := c.Site("", filepath.Join(shop, "app", "Models"))
	if err != nil || at.Name != "shop-app" {
		t.Fatalf("site at a subfolder: %+v %v", at, err)
	}
	// A pin wins over cipi.yml; "auto" gives it back.
	v := "8.6"
	if _, err := c.UpdateSite("shop-app", pl.SiteUpdate{PHP: &v}); err == nil {
		t.Fatal("8.6 is not published in this manifest: the pin must say so")
	}
	v = "auto"
	if s, err := c.UpdateSite("shop-app", pl.SiteUpdate{PHP: &v}); err != nil || s.PHPFrom != "cipi.yml" {
		t.Fatalf("auto: %+v %v", s, err)
	}
	if s, err := c.UpdateSite("shop-app", pl.SiteUpdate{Cipi: &pl.Binding{Profile: "prod", App: "shop"}}); err != nil || s.Cipi.App != "shop" {
		t.Fatalf("bind: %+v %v", s, err)
	}

	// Parking serves every folder of a directory.
	os.MkdirAll(filepath.Join(root, "code", "blog"), 0o755)
	os.WriteFile(filepath.Join(root, "code", "blog", "index.html"), []byte("<h1>blog</h1>"), 0o644)
	if err := c.Park(filepath.Join(root, "code")); err != nil {
		t.Fatal(err)
	}
	sites, _ := c.Sites()
	if len(sites) != 2 || sites[0].Name != "blog" || sites[0].Kind != "static" || !sites[0].Parked {
		t.Fatalf("parked: %+v", sites)
	}
	check, _ := e.EnvCheck("shop-app")
	if m := check["missing_locally"].([]string); len(m) != 1 || m[0] != "STRIPE_KEY" {
		t.Fatalf("env.required against .env: %v", check)
	}
	if err := c.Unlink("blog"); err == nil {
		t.Fatal("a parked folder is not unlinked")
	}
	if err := c.Unlink("shop-app"); err != nil {
		t.Fatal(err)
	}
	status, err := c.Status()
	// Unlinked, Shop App is served again as a folder of the parked directory.
	if err != nil || status.Sites != 2 || status.PHP.Default != "8.6" || len(status.PHP.Installed) != 1 {
		t.Fatalf("status: %+v %v", status, err)
	}
}

func TestDumpsFromTheCollector(t *testing.T) {
	e, _, root := newEnv(t)
	var got []Dump
	e.Emit = func(ev string, p any) {
		if ev == "local:dump" {
			got = append(got, p.(Dump))
		}
	}
	// The collector's request, as PHP writes it.
	conn, err := net.Dial("unix", e.Socket)
	if err != nil {
		t.Fatal(err)
	}
	body := `{"type":"dump","site":"shop","request":"ab12","url":"GET /","html":"<pre>1</pre>","text":"1","file":"/x/routes/web.php","line":12}`
	conn.Write([]byte("POST /v1/dumps HTTP/1.1\r\nHost: cipid\r\nContent-Type: application/json\r\nContent-Length: " + itoa(len(body)) + "\r\nConnection: close\r\n\r\n" + body))
	buf := make([]byte, 256)
	conn.Read(buf)
	conn.Close()
	if len(e.Dumps("shop")) != 1 || len(got) != 1 || got[0].Line != 12 {
		t.Fatalf("dumps: %+v", e.Dumps(""))
	}
	_ = root
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }
