//go:build darwin

package local

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	pl "github.com/cipi-sh/cli/pkg/local"
)

// MacPlatform is the setup on macOS.
type MacPlatform struct{}

// Setup puts in place only what is missing: the case-sensitive data volume
// (no password), the resolver of the TLD (/etc/resolver/<tld>, pointing at
// cipid's DNS port: an administrator password) and the trust of the local CA
// (macOS asks for it in a dialog of its own). Run again, it picks up where it
// stopped.
func (p MacPlatform) Setup(tld, caFile, dataDir string) error {
	if err := ensureVolume(dataDir); err != nil {
		return err
	}
	dns, ca, _ := p.Checks(tld, caFile, dataDir)
	if !dns.OK {
		script := fmt.Sprintf(`mkdir -p /etc/resolver && printf 'nameserver 127.0.0.1\nport %d\n' > /etc/resolver/%s`, DNSPort, tld)
		osa := fmt.Sprintf(`do shell script "%s" with administrator privileges with prompt "Cipi sets up .%s domains: they point at this Mac."`,
			strings.ReplaceAll(script, `"`, `\"`), tld)
		if out, err := exec.Command("/usr/bin/osascript", "-e", osa).CombinedOutput(); err != nil {
			return fmt.Errorf("setup not completed: %s", strings.TrimSpace(string(out)))
		}
	}
	if !ca.OK {
		return trustCA(caFile)
	}
	return nil
}

// trustCA trusts the local CA for this user, in the login keychain. Since
// macOS 11 a change to the trust settings needs the person's confirmation in a
// dialog of macOS: run as root (do shell script … with administrator
// privileges) there is no window for it and security fails with "The
// authorization was denied since no user interaction was possible". Run as the
// user, macOS shows the dialog itself. The CA can only sign .<tld> names and
// localhost.
func trustCA(caFile string) error {
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	keychain := filepath.Join(home, "Library", "Keychains", "login.keychain-db")
	out, err := exec.Command("/usr/bin/security", "add-trusted-cert", "-r", "trustRoot", "-k", keychain, caFile).CombinedOutput()
	if err != nil {
		return fmt.Errorf("the certificate authority is not trusted yet: %s. In Terminal: security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db %q",
			strings.TrimSpace(string(out)), caFile)
	}
	return nil
}

func (MacPlatform) Checks(tld, caFile, dataDir string) (dns, ca, volume pl.Check) {
	if data, err := os.ReadFile("/etc/resolver/" + tld); err == nil && strings.Contains(string(data), fmt.Sprintf("port %d", DNSPort)) {
		dns = pl.Check{OK: true, Detail: "/etc/resolver/" + tld}
	} else {
		dns = pl.Check{OK: false, Detail: "run the setup: Local → Set up"}
	}
	if exec.Command("/usr/bin/security", "verify-cert", "-c", caFile, "-p", "ssl").Run() == nil {
		ca = pl.Check{OK: true, Detail: "trusted by this Mac"}
	} else {
		ca = pl.Check{OK: false, Detail: "not trusted yet: run the setup"}
	}
	if mounted(dataDir) {
		volume = pl.Check{OK: true, Detail: "case-sensitive APFS at " + dataDir}
	} else {
		volume = pl.Check{OK: false, Detail: "not mounted: run the setup"}
	}
	return
}

func image(dataDir string) string {
	return filepath.Join(filepath.Dir(dataDir), "data.sparseimage")
}

func mounted(dir string) bool {
	var a, b syscall.Stat_t
	if syscall.Stat(dir, &a) != nil || syscall.Stat(filepath.Dir(dir), &b) != nil {
		return false
	}
	return a.Dev != b.Dev
}

// ensureVolume makes (once) and mounts the case-sensitive volume of the
// databases: on it MariaDB keeps lower_case_table_names=0, as on Ubuntu.
func ensureVolume(dataDir string) error {
	if mounted(dataDir) {
		return nil
	}
	img := image(dataDir)
	if _, err := os.Stat(img); err != nil {
		out, err := exec.Command("/usr/bin/hdiutil", "create", "-size", "64g", "-type", "SPARSE", "-fs", "Case-sensitive APFS", "-volname", "Cipi Data", strings.TrimSuffix(img, ".sparseimage")).CombinedOutput()
		if err != nil {
			return fmt.Errorf("creating the data volume: %s", strings.TrimSpace(string(out)))
		}
	}
	return MacPlatform{}.Mount(dataDir)
}

func (MacPlatform) Mount(dataDir string) error {
	if mounted(dataDir) {
		return nil
	}
	img := image(dataDir)
	if _, err := os.Stat(img); err != nil {
		return nil // not made yet: the setup makes it
	}
	_ = os.MkdirAll(dataDir, 0o700)
	out, err := exec.Command("/usr/bin/hdiutil", "attach", "-nobrowse", "-owners", "on", "-mountpoint", dataDir, img).CombinedOutput()
	if err != nil {
		return fmt.Errorf("mounting the data volume: %s", strings.TrimSpace(string(out)))
	}
	return nil
}
