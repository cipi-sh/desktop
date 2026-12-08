// Package gitx is Cipi for Mac's Git: the git of the Mac (Xcode's command
// line tools), its machine-readable output parsed — so hooks, signing, LFS
// and credentials work as in the terminal — and the few guards a deploy
// platform adds: no force push, no .env or secret committed.
package gitx

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Git is the git binary.
var Git = "git"

func run(dir string, args ...string) (string, error) {
	cmd := exec.Command(Git, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "LC_ALL=C")
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	done := make(chan error, 1)
	if err := cmd.Start(); err != nil {
		return "", err
	}
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		if err != nil {
			msg := strings.TrimSpace(errb.String())
			if msg == "" {
				msg = strings.TrimSpace(out.String())
			}
			return out.String(), errors.New(msg)
		}
	case <-time.After(5 * time.Minute):
		_ = cmd.Process.Kill()
		return "", errors.New("git did not finish in 5 minutes")
	}
	return out.String(), nil
}

// IsRepo says whether dir is the top of a work tree.
func IsRepo(dir string) bool {
	top, err := run(dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return false
	}
	a, _ := filepath.EvalSymlinks(strings.TrimSpace(top))
	b, _ := filepath.EvalSymlinks(dir)
	return a == b
}

// File is a changed file of the work tree.
type File struct {
	Path     string `json:"path"`
	Staged   string `json:"staged"`   // M, A, D, R… or "."
	Unstaged string `json:"unstaged"` // idem; "?" untracked
	From     string `json:"from,omitempty"`
}

// Status is the work tree: branch, upstream, ahead/behind, changes.
type Status struct {
	Branch   string `json:"branch"`
	Head     string `json:"head"`
	Upstream string `json:"upstream"`
	Ahead    int    `json:"ahead"`
	Behind   int    `json:"behind"`
	Files    []File `json:"files"`
	Detached bool   `json:"detached"`
}

// ReadStatus parses `git status --porcelain=v2 --branch`.
func ReadStatus(dir string) (Status, error) {
	out, err := run(dir, "status", "--porcelain=v2", "--branch", "--untracked-files=all", "-z")
	if err != nil {
		return Status{}, err
	}
	return parseStatus(out), nil
}

func parseStatus(out string) Status {
	st := Status{Files: []File{}}
	entries := strings.Split(out, "\x00")
	for i := 0; i < len(entries); i++ {
		e := entries[i]
		switch {
		case strings.HasPrefix(e, "# branch.oid "):
			st.Head = strings.TrimPrefix(e, "# branch.oid ")
		case strings.HasPrefix(e, "# branch.head "):
			st.Branch = strings.TrimPrefix(e, "# branch.head ")
			st.Detached = st.Branch == "(detached)"
		case strings.HasPrefix(e, "# branch.upstream "):
			st.Upstream = strings.TrimPrefix(e, "# branch.upstream ")
		case strings.HasPrefix(e, "# branch.ab "):
			fmt.Sscanf(strings.TrimPrefix(e, "# branch.ab "), "+%d -%d", &st.Ahead, &st.Behind)
		case strings.HasPrefix(e, "1 "):
			f := strings.SplitN(e, " ", 9)
			if len(f) == 9 {
				st.Files = append(st.Files, File{Path: f[8], Staged: f[1][:1], Unstaged: f[1][1:]})
			}
		case strings.HasPrefix(e, "2 "):
			f := strings.SplitN(e, " ", 10)
			if len(f) == 10 {
				from := ""
				if i+1 < len(entries) {
					from = entries[i+1]
					i++
				}
				st.Files = append(st.Files, File{Path: f[9], Staged: f[1][:1], Unstaged: f[1][1:], From: from})
			}
		case strings.HasPrefix(e, "u "):
			f := strings.SplitN(e, " ", 11)
			if len(f) == 11 {
				st.Files = append(st.Files, File{Path: f[10], Staged: "U", Unstaged: "U"})
			}
		case strings.HasPrefix(e, "? "):
			st.Files = append(st.Files, File{Path: strings.TrimPrefix(e, "? "), Staged: ".", Unstaged: "?"})
		}
	}
	return st
}

// Branch is a local or remote branch.
type Branch struct {
	Name     string `json:"name"`
	Remote   bool   `json:"remote"`
	Head     string `json:"head"`
	Upstream string `json:"upstream,omitempty"`
	Ahead    int    `json:"ahead"`
	Behind   int    `json:"behind"`
	Gone     bool   `json:"gone,omitempty"`
	Date     string `json:"date"`
	Subject  string `json:"subject"`
	Current  bool   `json:"current"`
}

var trackRe = regexp.MustCompile(`(ahead|behind) (\d+)`)

// Branches lists local and remote branches, newest first.
func Branches(dir string) ([]Branch, error) {
	out, err := run(dir, "for-each-ref", "--sort=-committerdate", "--format=%(refname)%00%(objectname)%00%(upstream:short)%00%(upstream:track)%00%(committerdate:iso-strict)%00%(subject)%00%(HEAD)", "refs/heads", "refs/remotes")
	if err != nil {
		return nil, err
	}
	var list []Branch
	for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
		f := strings.Split(line, "\x00")
		if len(f) < 7 || strings.HasSuffix(f[0], "/HEAD") {
			continue
		}
		b := Branch{Head: f[1], Upstream: f[2], Date: f[4], Subject: f[5], Current: f[6] == "*"}
		switch {
		case strings.HasPrefix(f[0], "refs/heads/"):
			b.Name = strings.TrimPrefix(f[0], "refs/heads/")
		case strings.HasPrefix(f[0], "refs/remotes/"):
			b.Name, b.Remote = strings.TrimPrefix(f[0], "refs/remotes/"), true
		}
		b.Gone = strings.Contains(f[3], "gone")
		for _, m := range trackRe.FindAllStringSubmatch(f[3], -1) {
			n, _ := strconv.Atoi(m[2])
			if m[1] == "ahead" {
				b.Ahead = n
			} else {
				b.Behind = n
			}
		}
		list = append(list, b)
	}
	return list, nil
}

// Commit is one commit of a log.
type Commit struct {
	Hash    string `json:"hash"`
	Short   string `json:"short"`
	Author  string `json:"author"`
	Date    string `json:"date"`
	Subject string `json:"subject"`
}

// Log lists the commits of a range or a ref.
func Log(dir, rangeOrRef string, max int) ([]Commit, error) {
	out, err := run(dir, "log", "--format=%H%x00%h%x00%an%x00%aI%x00%s", fmt.Sprintf("-n%d", max), rangeOrRef, "--")
	if err != nil {
		return nil, err
	}
	commits := []Commit{}
	for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
		f := strings.Split(line, "\x00")
		if len(f) == 5 {
			commits = append(commits, Commit{Hash: f[0], Short: f[1], Author: f[2], Date: f[3], Subject: f[4]})
		}
	}
	return commits, nil
}

// RemoteURL is the URL of origin.
func RemoteURL(dir string) string {
	out, err := run(dir, "remote", "get-url", "origin")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(out)
}

// NormalizeRemote makes the forms of a repository URL comparable:
// git@github.com:org/shop.git, https://github.com/org/shop → github.com/org/shop.
func NormalizeRemote(url string) string {
	u := strings.TrimSpace(strings.ToLower(url))
	u = strings.TrimSuffix(strings.TrimSuffix(u, "/"), ".git")
	for _, p := range []string{"https://", "http://", "ssh://", "git://"} {
		u = strings.TrimPrefix(u, p)
	}
	// Credentials or a user before the host (user:token@host/…, git@host:…).
	if at := strings.Index(u, "@"); at >= 0 && at < strings.Index(u+"/", "/") {
		u = u[at+1:]
	}
	if i := strings.Index(u, ":"); i >= 0 && !strings.Contains(u[:i], "/") {
		rest := u[i+1:]
		if j := strings.Index(rest, "/"); j >= 0 {
			if _, err := strconv.Atoi(rest[:j]); err == nil { // a port
				rest = rest[j+1:]
			}
		}
		u = u[:i] + "/" + rest
	}
	return u
}

// Compare is what moves from one commit to another: what a deploy would put live.
type Compare struct {
	From       string   `json:"from"`
	To         string   `json:"to"`
	Known      bool     `json:"known"` // the deployed commit is in this clone
	Commits    []Commit `json:"commits"`
	Files      []File   `json:"files"`
	Migrations []string `json:"migrations"`
	CipiYml    bool     `json:"cipi_yml"`
	Lockfiles  []string `json:"lockfiles"`
	Env        bool     `json:"env_example"`
}

// CompareRange tells what is in to and not in from.
func CompareRange(dir, from, to string) (Compare, error) {
	c := Compare{From: from, To: to, Commits: []Commit{}, Files: []File{}, Migrations: []string{}, Lockfiles: []string{}}
	if _, err := run(dir, "cat-file", "-e", from+"^{commit}"); err != nil {
		return c, nil // not fetched here: nothing to compare
	}
	c.Known = true
	commits, err := Log(dir, from+".."+to, 200)
	if err != nil {
		return c, err
	}
	c.Commits = commits
	out, err := run(dir, "diff", "--name-status", "-z", "--find-renames", from+"..."+to)
	if err != nil {
		return c, err
	}
	f := strings.Split(strings.TrimRight(out, "\x00"), "\x00")
	for i := 0; i+1 < len(f); i++ {
		status := f[i]
		file := File{Staged: status[:1], Path: f[i+1]}
		i++
		if strings.HasPrefix(status, "R") || strings.HasPrefix(status, "C") {
			if i+1 < len(f) {
				file.From, file.Path = file.Path, f[i+1]
				i++
			}
		}
		c.Files = append(c.Files, file)
		switch {
		case strings.Contains(file.Path, "database/migrations/") && file.Staged != "D":
			c.Migrations = append(c.Migrations, filepath.Base(file.Path))
		case file.Path == "cipi.yml" || strings.HasPrefix(file.Path, "cipi-") && strings.HasSuffix(file.Path, ".yml"):
			c.CipiYml = true
		case file.Path == "composer.lock" || file.Path == "package-lock.json" || file.Path == "yarn.lock" || file.Path == "pnpm-lock.yaml" || file.Path == "bun.lockb":
			c.Lockfiles = append(c.Lockfiles, file.Path)
		case file.Path == ".env.example":
			c.Env = true
		}
	}
	return c, nil
}

// Diff is the patch of one file, staged or not.
func Diff(dir, file string, staged bool) (string, error) {
	args := []string{"diff", "--no-color", "--no-ext-diff"}
	if staged {
		args = append(args, "--cached")
	}
	out, err := run(dir, append(args, "--", file)...)
	if err == nil && out == "" && !staged {
		// An untracked file: its content.
		if data, rerr := os.ReadFile(filepath.Join(dir, file)); rerr == nil && len(data) < 512<<10 {
			return "+++ " + file + " (new)\n" + string(data), nil
		}
	}
	return out, err
}

// ── Actions ──────────────────────────────────────────────────────────────

var secretRe = regexp.MustCompile(`(?i)(-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----|aws_secret_access_key\s*=|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|sk_live_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})`)

// envFile says whether a path is an environment file that must not be committed.
func envFile(path string) bool {
	base := filepath.Base(path)
	return base == ".env" || (strings.HasPrefix(base, ".env.") && base != ".env.example" && base != ".env.testing.example" && !strings.HasSuffix(base, ".example"))
}

// GuardStaged refuses a commit that would carry a .env or a secret.
func GuardStaged(dir string) error {
	out, err := run(dir, "diff", "--cached", "--name-only", "-z")
	if err != nil {
		return err
	}
	for _, f := range strings.Split(strings.TrimRight(out, "\x00"), "\x00") {
		if f != "" && envFile(f) {
			return fmt.Errorf("%s is staged: environment files hold secrets and stay out of Git (add it to .gitignore)", f)
		}
	}
	patch, err := run(dir, "diff", "--cached", "--no-color", "-U0")
	if err != nil {
		return err
	}
	for _, line := range strings.Split(patch, "\n") {
		if strings.HasPrefix(line, "+") && !strings.HasPrefix(line, "+++") && secretRe.MatchString(line) {
			return fmt.Errorf("the staged changes contain what looks like a secret (%s…): remove it, or commit from the terminal if it is not one", secretRe.FindString(line)[:12])
		}
	}
	return nil
}

var branchRe = regexp.MustCompile(`^[A-Za-z0-9._/-]+$`)

func validBranch(name string) error {
	if !branchRe.MatchString(name) || strings.HasPrefix(name, "-") || strings.Contains(name, "..") {
		return fmt.Errorf("%q is not a branch name", name)
	}
	return nil
}

// Do runs an action on a repository. protected are the branches deployed to
// production: they are never force-pushed (no action here force-pushes) and
// never deleted from here.
func Do(dir, action string, args map[string]string, protected map[string]bool) (string, error) {
	switch action {
	case "fetch":
		return run(dir, "fetch", "--all", "--prune")
	case "pull":
		// Rebase local commits on top, never a merge commit nobody asked for.
		return run(dir, "pull", "--rebase", "--autostash")
	case "push":
		st, err := ReadStatus(dir)
		if err != nil {
			return "", err
		}
		if st.Detached {
			return "", errors.New("no branch is checked out")
		}
		if st.Upstream == "" {
			return run(dir, "push", "--set-upstream", "origin", st.Branch)
		}
		return run(dir, "push")
	case "checkout":
		if err := validBranch(args["branch"]); err != nil {
			return "", err
		}
		return run(dir, "switch", args["branch"])
	case "branch":
		if err := validBranch(args["name"]); err != nil {
			return "", err
		}
		from := args["from"]
		if from == "" {
			from = "HEAD"
		}
		return run(dir, "switch", "-c", args["name"], from)
	case "stage":
		return run(dir, "add", "--", args["path"])
	case "unstage":
		return run(dir, "restore", "--staged", "--", args["path"])
	case "stage-all":
		if _, err := run(dir, "add", "--all"); err != nil {
			return "", err
		}
		// .env files are never staged by "all", even if not ignored.
		st, _ := ReadStatus(dir)
		for _, f := range st.Files {
			if envFile(f.Path) && f.Staged != "." {
				_, _ = run(dir, "restore", "--staged", "--", f.Path)
			}
		}
		return "", nil
	case "discard":
		if args["untracked"] == "1" {
			return run(dir, "clean", "-f", "--", args["path"])
		}
		return run(dir, "restore", "--worktree", "--", args["path"])
	case "commit":
		msg := strings.TrimSpace(args["message"])
		if msg == "" {
			return "", errors.New("write a commit message")
		}
		if err := GuardStaged(dir); err != nil {
			return "", err
		}
		return run(dir, "commit", "-m", msg)
	case "stash":
		return run(dir, "stash", "push", "--include-untracked", "-m", "Cipi for Mac")
	case "stash-pop":
		return run(dir, "stash", "pop")
	case "merge":
		if err := validBranch(args["branch"]); err != nil {
			return "", err
		}
		return run(dir, "merge", "--no-edit", args["branch"])
	case "promote":
		// Merge from into to, then push to: what a deploy on push puts live.
		from, to := args["from"], args["to"]
		if err := validBranch(from); err != nil {
			return "", err
		}
		if err := validBranch(to); err != nil {
			return "", err
		}
		st, err := ReadStatus(dir)
		if err != nil {
			return "", err
		}
		for _, f := range st.Files {
			if f.Unstaged != "?" {
				return "", errors.New("commit or stash your changes first")
			}
		}
		back := st.Branch
		if _, err := run(dir, "switch", to); err != nil {
			return "", err
		}
		if _, err := run(dir, "pull", "--ff-only"); err != nil {
			_, _ = run(dir, "switch", back)
			return "", fmt.Errorf("%s cannot be brought up to date without a merge: %v", to, err)
		}
		if _, err := run(dir, "merge", "--no-ff", "--no-edit", from); err != nil {
			_, _ = run(dir, "merge", "--abort")
			_, _ = run(dir, "switch", back)
			return "", fmt.Errorf("%s does not merge cleanly into %s: resolve it in your editor", from, to)
		}
		out, err := run(dir, "push", "origin", to)
		_, _ = run(dir, "switch", back)
		return out, err
	case "delete-branch":
		name := args["branch"]
		if err := validBranch(name); err != nil {
			return "", err
		}
		if protected[name] {
			return "", fmt.Errorf("%s is deployed to production: it is not deleted from here", name)
		}
		out, err := run(dir, "branch", "-d", name)
		if err != nil {
			return out, err
		}
		if args["remote"] == "1" {
			return run(dir, "push", "origin", "--delete", name)
		}
		return out, nil
	}
	return "", fmt.Errorf("unknown action %q", action)
}
