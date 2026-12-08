package main

import (
	"errors"
	"log"
	"os"
	"path/filepath"

	pl "github.com/cipi-sh/cli/pkg/local"
	"github.com/cipi-sh/desktop/daemon/internal/local"
	"github.com/cipi-sh/desktop/daemon/internal/server"
	"github.com/cipi-sh/desktop/daemon/internal/service"
	"github.com/cipi-sh/desktop/daemon/internal/store"
)

func bundledManifest() string {
	if p := os.Getenv("CIPI_RUNTIMES_MANIFEST"); p != "" {
		return p
	}
	if p := filepath.Join(resourcesDir(), "runtimes", "manifest.json"); fileExists(p) {
		return p
	}
	return filepath.Join("..", "runtimes", "manifest.json") // npm run preview, from daemon/
}

func fileExists(p string) bool { _, err := os.Stat(p); return err == nil }

// newEnv lays out the local environment under ~/Library/Application Support/Cipi.
func newEnv(st *store.Store, hub *server.Hub, socket string, httpPort, httpsPort int) *local.Env {
	base := store.Dir()
	root := filepath.Join(base, "local")
	rt := &local.Runtimes{Dir: filepath.Join(base, "runtimes"), Bundled: bundledManifest()}
	rt.Progress = func(name, series string, done, total int64) {
		hub.Emit("local:progress", map[string]any{"runtime": name, "series": series, "done": done, "total": total})
	}
	mail := &local.Mailbox{OnMessage: func(m local.Message) { hub.Emit("local:mail", m) }}
	sup := local.NewSupervisor()
	sup.OnChange = func(name string, running bool) {
		hub.Emit("local:process", map[string]any{"name": name, "running": running})
	}
	return &local.Env{Store: st, Paths: local.NewPaths(root, filepath.Join(root, "data")), Runtimes: rt, Sup: sup, Mail: mail,
		Emit: hub.Emit, Version: Version, Socket: socket, HTTPPort: httpPort, HTTPSPort: httpsPort, Platform: local.MacPlatform{}}
}

// phpFor is the PHP that runs Cipi's own PHP (the connectors): the default
// of the environment, installed when needed.
func phpFor(env *local.Env) func() (string, error) {
	return func() (string, error) {
		if p := os.Getenv("CIPI_PHP"); p != "" {
			return p, nil
		}
		v := env.Status().PHP.Default
		if err := env.Runtimes.Install("php", v); err != nil {
			if p, perr := findPHP(); perr == nil {
				return p, nil
			}
			return "", errors.New("the connectors run on the PHP of the local environment: " + err.Error())
		}
		return filepath.Join(env.Runtimes.Path("php", v), "bin", "php"), nil
	}
}

// localHandlers are the channels of the Local page.
func localHandlers(env *local.Env) map[string]service.Handler {
	str := func(a map[string]any, k string) string { s, _ := a[k].(string); return s }
	ok := func(v any, err error) (any, error) {
		if err != nil {
			return map[string]any{"ok": false, "error": map[string]any{"message": err.Error()}}, nil
		}
		return map[string]any{"ok": true, "result": v}, nil
	}
	sites := func() []pl.Site {
		c := pl.NewClientFor(env.Socket)
		s, _ := c.Sites()
		return s
	}
	return map[string]service.Handler{
		"local:status": func(map[string]any) (any, error) { return env.Status(), nil },
		"local:sites":  func(map[string]any) (any, error) { return sites(), nil },
		"local:link":   func(a map[string]any) (any, error) { return ok(env.Link(str(a, "path"), str(a, "name"))) },
		"local:unlink": func(a map[string]any) (any, error) { return ok(nil, env.Unlink(str(a, "name"))) },
		"local:update": func(a map[string]any) (any, error) {
			u := pl.SiteUpdate{}
			if v, has := a["php"].(string); has {
				u.PHP = &v
			}
			if v, has := a["secure"].(bool); has {
				u.Secure = &v
			}
			if b, has := a["cipi"].(map[string]any); has {
				u.Cipi = &pl.Binding{Profile: str(b, "profile"), App: str(b, "app")}
			}
			u.Unbind, _ = a["unbind"].(bool)
			return ok(env.Update(str(a, "name"), u))
		},
		"local:park":   func(a map[string]any) (any, error) { return ok(nil, env.Park(str(a, "path"))) },
		"local:forget": func(a map[string]any) (any, error) { return ok(nil, env.Forget(str(a, "path"))) },
		"local:parked": func(map[string]any) (any, error) {
			p, _ := pl.NewClientFor(env.Socket).Parked()
			if p == nil {
				p = []string{}
			}
			return p, nil
		},
		"local:use": func(a map[string]any) (any, error) { return ok(env.UsePHP(str(a, "version"))) },
		"local:runtimes": func(map[string]any) (any, error) {
			m, err := env.Runtimes.Manifest()
			if err != nil {
				return ok(nil, err)
			}
			installed := map[string]map[string]string{}
			for name, series := range m.Runtimes {
				installed[name] = map[string]string{}
				for s := range series {
					if v, has := env.Runtimes.Installed(name, s); has {
						installed[name][s] = v
					}
				}
			}
			return ok(map[string]any{"manifest": m, "installed": installed}, nil)
		},
		"local:install": func(a map[string]any) (any, error) {
			name, series := str(a, "runtime"), str(a, "series")
			err := env.Runtimes.Install(name, series)
			if err == nil {
				_ = env.Apply()
			}
			return ok(map[string]any{"runtime": name, "series": series}, err)
		},
		"local:refresh-runtimes": func(map[string]any) (any, error) { return ok(env.Runtimes.Refresh()) },
		"local:service":          func(a map[string]any) (any, error) { return ok(env.ServiceAction(str(a, "name"), str(a, "action"))) },
		"local:db-create":        func(a map[string]any) (any, error) { return ok(env.CreateDatabase(str(a, "engine"), str(a, "name"))) },
		"local:mail":             func(a map[string]any) (any, error) { return env.Mail.List(str(a, "inbox")), nil },
		"local:mail-get": func(a map[string]any) (any, error) {
			id, _ := a["id"].(float64)
			m, found := env.Mail.Get(int(id))
			if !found {
				return nil, nil
			}
			return m, nil
		},
		"local:mail-clear": func(a map[string]any) (any, error) { env.Mail.Clear(str(a, "inbox")); return true, nil },
		"local:dumps":      func(a map[string]any) (any, error) { return env.Dumps(str(a, "site")), nil },
		"local:logs": func(a map[string]any) (any, error) {
			lines, file, err := env.Logs(str(a, "site"), str(a, "kind"), 300)
			return ok(map[string]any{"lines": lines, "file": file}, err)
		},
		"local:env-check": func(a map[string]any) (any, error) { return ok(env.EnvCheck(str(a, "site"))) },
		"local:setup": func(map[string]any) (any, error) {
			st := env.Status()
			err := env.Platform.Setup(st.TLD, filepath.Join(env.Paths.Root, "ca", "ca.pem"), env.Paths.Data)
			if err == nil {
				_ = env.Apply()
			}
			return ok(env.Status(), err)
		},
	}
}

func startLocal(env *local.Env) {
	if err := env.Start(); err != nil {
		log.Printf("local environment: %v", err)
	}
}
