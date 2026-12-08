package main

import (
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/cipi-sh/desktop/daemon/internal/cipiapi"
	"github.com/cipi-sh/desktop/daemon/internal/gitx"
	"github.com/cipi-sh/desktop/daemon/internal/local"
	"github.com/cipi-sh/desktop/daemon/internal/service"
	"github.com/cipi-sh/desktop/daemon/internal/store"
)

// gitState is kept in cipi-desktop.json ("git"): repositories added by hand
// (the local sites that are repositories are listed anyway).
type gitState struct {
	Repos []string `json:"repos"`
}

// Target is an app of a Cipi server built from a repository.
type Target struct {
	ServerID   int    `json:"server_id"`
	Server     string `json:"server"`
	App        string `json:"app"`
	Env        string `json:"env"`
	Branch     string `json:"branch"`
	Domain     string `json:"domain"`
	PreviewOf  string `json:"preview_of,omitempty"`
	Commit     string `json:"commit,omitempty"` // live now
	Subject    string `json:"subject,omitempty"`
	DeployedAt string `json:"deployed_at,omitempty"`
	Error      string `json:"error,omitempty"`
}

func str(a map[string]any, k string) string { s, _ := a[k].(string); return s }

// repos lists the repositories: local sites that are one, and those added.
func repos(st *store.Store, env *local.Env) []map[string]any {
	var gs gitState
	_ = st.Section("git", &gs)
	paths := map[string]string{} // path → site
	for _, p := range gs.Repos {
		paths[p] = ""
	}
	if sites, err := env.SitesList(); err == nil {
		for _, s := range sites {
			if gitx.IsRepo(s.Path) {
				paths[s.Path] = s.Name
			}
		}
	}
	out := []map[string]any{}
	for p, site := range paths {
		r := map[string]any{"path": p, "name": filepath.Base(p), "site": site, "remote": gitx.NormalizeRemote(gitx.RemoteURL(p))}
		if s, err := gitx.ReadStatus(p); err == nil {
			r["branch"], r["ahead"], r["behind"], r["changes"] = s.Branch, s.Ahead, s.Behind, len(s.Files)
		} else {
			r["error"] = err.Error()
		}
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool { return out[i]["name"].(string) < out[j]["name"].(string) })
	return out
}

// targets finds, on every active server, the apps built from a repository,
// with the commit each one serves now.
func targets(svc *service.Service, remote string) []Target {
	if remote == "" {
		return []Target{}
	}
	var mu sync.Mutex
	var wg sync.WaitGroup
	out := []Target{}
	for _, p := range svc.Store.PublicServers() {
		if !p.IsActive {
			continue
		}
		wg.Add(1)
		go func(id int, name string) {
			defer wg.Done()
			client, err := svc.Client(id)
			if err != nil {
				return
			}
			body, err := client.Request("get", "/apps", cipiapi.Options{})
			if err != nil {
				return
			}
			list, _ := body.(map[string]any)["data"].([]any)
			// A preview is an app too: the ones /apps lists already are not added
			// again from the previews of their app.
			listed := map[string]bool{}
			for _, item := range list {
				if a, _ := item.(map[string]any); a != nil {
					listed[str(a, "app")] = true
				}
			}
			for _, item := range list {
				a, _ := item.(map[string]any)
				if a == nil || gitx.NormalizeRemote(str(a, "repository")) != remote {
					continue
				}
				t := Target{ServerID: id, Server: name, App: str(a, "app"), Env: str(a, "env"), Branch: str(a, "branch"), Domain: str(a, "domain"), PreviewOf: str(a, "preview_of")}
				if t.Env == "" {
					t.Env = "production"
				}
				if audit, err := client.Request("get", "/apps/"+t.App+"/deploy/audit", cipiapi.Options{Query: map[string]any{"days": 365.0}}); err == nil {
					records, _ := audit.(map[string]any)["data"].(map[string]any)["records"].([]any)
					for i := len(records) - 1; i >= 0; i-- {
						r, _ := records[i].(map[string]any)
						if r == nil || str(r, "commit") == "" || str(r, "event") == "failed" {
							continue
						}
						t.Commit, t.Subject, t.DeployedAt = str(r, "commit"), str(r, "subject"), str(r, "ts")
						break
					}
				} else {
					t.Error = cipiapi.ToError(err).Message
				}
				mu.Lock()
				out = append(out, t)
				mu.Unlock()
				// The previews of a branch, each an app of its own.
				if t.PreviewOf == "" {
					if pv, err := client.Request("get", "/apps/"+t.App+"/previews", cipiapi.Options{}); err == nil {
						rows, _ := pv.(map[string]any)["data"].(map[string]any)["previews"].([]any)
						for _, row := range rows {
							r, _ := row.(map[string]any)
							if r == nil || listed[str(r, "name")] {
								continue
							}
							mu.Lock()
							out = append(out, Target{ServerID: id, Server: name, App: str(r, "name"), Env: "preview", Branch: str(r, "branch"), Domain: str(r, "domain"), PreviewOf: t.App})
							mu.Unlock()
						}
					}
				}
			}
		}(p.ID, p.Name)
	}
	wg.Wait()
	sort.Slice(out, func(i, j int) bool {
		if (out[i].PreviewOf == "") != (out[j].PreviewOf == "") {
			return out[i].PreviewOf == ""
		}
		return out[i].Server+out[i].App < out[j].Server+out[j].App
	})
	return out
}

func knownRepo(st *store.Store, env *local.Env, path string) error {
	for _, r := range repos(st, env) {
		if r["path"] == path {
			return nil
		}
	}
	return fmt.Errorf("%s is not a repository of the app: add it first", path)
}

func gitHandlers(st *store.Store, env *local.Env, svc *service.Service, emit func(string, any)) map[string]service.Handler {
	ok := func(v any, err error) (any, error) {
		if err != nil {
			return map[string]any{"ok": false, "error": map[string]any{"message": err.Error()}}, nil
		}
		return map[string]any{"ok": true, "result": v}, nil
	}
	return map[string]service.Handler{
		"git:repos": func(map[string]any) (any, error) { return repos(st, env), nil },
		"git:add": func(a map[string]any) (any, error) {
			p := filepath.Clean(str(a, "path"))
			if !gitx.IsRepo(p) {
				return ok(nil, fmt.Errorf("%s is not the top folder of a Git repository", p))
			}
			var gs gitState
			_ = st.Section("git", &gs)
			for _, r := range gs.Repos {
				if r == p {
					return ok(true, nil)
				}
			}
			gs.Repos = append(gs.Repos, p)
			return ok(true, st.SaveSection("git", gs))
		},
		"git:remove": func(a map[string]any) (any, error) {
			var gs gitState
			_ = st.Section("git", &gs)
			kept := []string{}
			for _, r := range gs.Repos {
				if r != str(a, "path") {
					kept = append(kept, r)
				}
			}
			gs.Repos = kept
			return ok(true, st.SaveSection("git", gs))
		},
		// The map: the work tree, the branches, and where the repository is deployed.
		"git:overview": func(a map[string]any) (any, error) {
			p := str(a, "path")
			if err := knownRepo(st, env, p); err != nil {
				return ok(nil, err)
			}
			status, err := gitx.ReadStatus(p)
			if err != nil {
				return ok(nil, err)
			}
			branches, _ := gitx.Branches(p)
			remote := gitx.NormalizeRemote(gitx.RemoteURL(p))
			return ok(map[string]any{"status": status, "branches": branches, "remote": remote, "targets": targets(svc, remote)}, nil)
		},
		"git:log": func(a map[string]any) (any, error) {
			if err := knownRepo(st, env, str(a, "path")); err != nil {
				return ok(nil, err)
			}
			ref := str(a, "ref")
			if ref == "" {
				ref = "HEAD"
			}
			return ok(gitx.Log(str(a, "path"), ref, 80))
		},
		// What a deploy of a branch would put live, from the commit a target serves.
		"git:compare": func(a map[string]any) (any, error) {
			if err := knownRepo(st, env, str(a, "path")); err != nil {
				return ok(nil, err)
			}
			return ok(gitx.CompareRange(str(a, "path"), str(a, "from"), str(a, "to")))
		},
		"git:diff": func(a map[string]any) (any, error) {
			if err := knownRepo(st, env, str(a, "path")); err != nil {
				return ok(nil, err)
			}
			staged, _ := a["staged"].(bool)
			return ok(gitx.Diff(str(a, "path"), str(a, "file"), staged))
		},
		"git:action": func(a map[string]any) (any, error) {
			p := str(a, "path")
			if err := knownRepo(st, env, p); err != nil {
				return ok(nil, err)
			}
			args := map[string]string{}
			if m, has := a["args"].(map[string]any); has {
				for k, v := range m {
					args[k] = fmt.Sprint(v)
				}
			}
			// Branches that production apps deploy are protected.
			protected := map[string]bool{}
			if action := str(a, "action"); action == "delete-branch" {
				for _, t := range targets(svc, gitx.NormalizeRemote(gitx.RemoteURL(p))) {
					if t.Env == "production" && t.PreviewOf == "" {
						protected[t.Branch] = true
					}
				}
			}
			out, err := gitx.Do(p, str(a, "action"), args, protected)
			emit("git:changed", map[string]any{"path": p})
			return ok(strings.TrimSpace(out), err)
		},
	}
}
