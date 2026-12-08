package gitx

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func sh(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_AUTHOR_NAME=T", "GIT_AUTHOR_EMAIL=t@example.com", "GIT_COMMITTER_NAME=T", "GIT_COMMITTER_EMAIL=t@example.com")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v %s", args, err, out)
	}
}

func repo(t *testing.T) (origin, clone string) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("no git")
	}
	root := t.TempDir()
	origin = filepath.Join(root, "origin.git")
	sh(t, root, "init", "-q", "--bare", "-b", "main", origin)
	clone = filepath.Join(root, "shop")
	sh(t, root, "clone", "-q", origin, clone)
	sh(t, clone, "config", "user.name", "T")
	sh(t, clone, "config", "user.email", "t@example.com")
	os.WriteFile(filepath.Join(clone, "README.md"), []byte("shop\n"), 0o644)
	sh(t, clone, "add", ".")
	sh(t, clone, "commit", "-qm", "First")
	sh(t, clone, "push", "-q", "origin", "main")
	return origin, clone
}

func TestStatusBranchesCompare(t *testing.T) {
	_, dir := repo(t)
	if !IsRepo(dir) {
		t.Fatal("a clone is a repo")
	}
	deployed := strings.TrimSpace(mustRun(t, dir, "rev-parse", "HEAD"))
	os.MkdirAll(filepath.Join(dir, "database", "migrations"), 0o755)
	os.WriteFile(filepath.Join(dir, "database", "migrations", "2026_12_08_000000_add_gift_cards.php"), []byte("<?php"), 0o644)
	os.WriteFile(filepath.Join(dir, "cipi.yml"), []byte("app:\n  php: \"8.6\"\n"), 0o644)
	os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("x"), 0o644)

	st, err := ReadStatus(dir)
	if err != nil || st.Branch != "main" || st.Upstream != "origin/main" || len(st.Files) != 3 {
		t.Fatalf("status: %+v %v", st, err)
	}
	if _, err := Do(dir, "stage", map[string]string{"path": "database"}, nil); err != nil {
		t.Fatal(err)
	}
	Do(dir, "stage", map[string]string{"path": "cipi.yml"}, nil)
	if _, err := Do(dir, "commit", map[string]string{"message": "Gift cards"}, nil); err != nil {
		t.Fatal(err)
	}
	st, _ = ReadStatus(dir)
	if st.Ahead != 1 || len(st.Files) != 1 {
		t.Fatalf("one commit ahead, notes.txt left: %+v", st)
	}
	c, err := CompareRange(dir, deployed, "HEAD")
	if err != nil || !c.Known || len(c.Commits) != 1 || len(c.Migrations) != 1 || !c.CipiYml {
		t.Fatalf("compare: %+v %v", c, err)
	}
	unknown, _ := CompareRange(dir, "0123456789abcdef0123456789abcdef01234567", "HEAD")
	if unknown.Known {
		t.Fatal("a commit not in the clone is not compared")
	}
	if _, err := Do(dir, "push", nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := Do(dir, "branch", map[string]string{"name": "feature/cart"}, nil); err != nil {
		t.Fatal(err)
	}
	branches, _ := Branches(dir)
	names := []string{}
	for _, b := range branches {
		names = append(names, b.Name)
	}
	if !strings.Contains(strings.Join(names, ","), "feature/cart") || !strings.Contains(strings.Join(names, ","), "origin/main") {
		t.Fatalf("branches: %v", names)
	}
	if _, err := Do(dir, "delete-branch", map[string]string{"branch": "main"}, map[string]bool{"main": true}); err == nil {
		t.Fatal("a production branch is not deleted")
	}
	if _, err := Do(dir, "checkout", map[string]string{"branch": "--force"}, nil); err == nil {
		t.Fatal("option-like branch names are refused")
	}
}

func TestGuards(t *testing.T) {
	_, dir := repo(t)
	os.WriteFile(filepath.Join(dir, ".env"), []byte("APP_KEY=x\n"), 0o644)
	// A key shaped like a live Stripe key, built here so no scanner mistakes the test for a leak.
	fake := "sk_" + "live_" + strings.Repeat("x", 24)
	os.WriteFile(filepath.Join(dir, "config.php"), []byte("<?php return ['k' => '"+fake+"'];\n"), 0o644)
	Do(dir, "stage-all", nil, nil)
	st, _ := ReadStatus(dir)
	for _, f := range st.Files {
		if f.Path == ".env" && f.Staged != "." {
			t.Fatal(".env must not be staged by stage-all")
		}
	}
	if _, err := Do(dir, "commit", map[string]string{"message": "Config"}, nil); err == nil || !strings.Contains(err.Error(), "secret") {
		t.Fatalf("a live Stripe key must stop the commit: %v", err)
	}
	sh(t, dir, "add", "-f", ".env")
	if err := GuardStaged(dir); err == nil || !strings.Contains(err.Error(), ".env") {
		t.Fatalf(".env staged by hand is refused: %v", err)
	}
}

func TestNormalizeRemote(t *testing.T) {
	for in, want := range map[string]string{
		"git@github.com:Example-Org/shop.git":       "github.com/example-org/shop",
		"https://github.com/example-org/shop":       "github.com/example-org/shop",
		"ssh://git@gitlab.example.com:2222/a/b.git": "gitlab.example.com/a/b",
		"https://user:tok@git.example.com/a/b.git/": "git.example.com/a/b",
	} {
		if got := NormalizeRemote(in); got != want {
			t.Errorf("%s → %s, want %s", in, got, want)
		}
	}
}

func mustRun(t *testing.T, dir string, args ...string) string {
	out, err := run(dir, args...)
	if err != nil {
		t.Fatal(err)
	}
	return out
}
