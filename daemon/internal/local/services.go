package local

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

// The services of the environment, configured like a Cipi server's: the
// MariaDB of the server's series with utf8mb4 and case-sensitive table
// names (its data is on the case-sensitive volume), PostgreSQL, Valkey.

// ServiceSpec says how to set up and run a service from its runtime.
type ServiceSpec struct {
	Name    string // mariadb, mysql, pgsql, valkey
	Runtime string // runtime name in the manifest
	Port    int
}

// Services known to the environment.
var Services = []ServiceSpec{
	{Name: "mariadb", Runtime: "mariadb", Port: 3306},
	{Name: "mysql", Runtime: "mysql", Port: 3307},
	{Name: "pgsql", Runtime: "postgresql", Port: 5432},
	{Name: "valkey", Runtime: "valkey", Port: 6379},
}

// SpecOf returns the spec of a service.
func SpecOf(name string) (ServiceSpec, bool) {
	for _, s := range Services {
		if s.Name == name {
			return s, true
		}
	}
	return ServiceSpec{}, false
}

func run(dir string, cmd ...string) error {
	c := exec.Command(cmd[0], cmd[1:]...)
	c.Dir = dir
	out, err := c.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%s: %v: %s", filepath.Base(cmd[0]), err, strings.TrimSpace(string(out)))
	}
	return nil
}

// Prepare initialises the data folder of a service once.
func Prepare(spec ServiceSpec, rt string, p Paths) error {
	data := filepath.Join(p.Data, spec.Name)
	if _, err := os.Stat(filepath.Join(data, ".cipi-ready")); err == nil {
		return nil
	}
	if err := os.MkdirAll(data, 0o700); err != nil {
		return err
	}
	var err error
	switch spec.Name {
	case "mariadb":
		installer := filepath.Join(rt, "scripts", "mariadb-install-db")
		err = run(rt, installer, "--no-defaults", "--basedir="+rt, "--datadir="+data, "--auth-root-authentication-method=normal", "--skip-test-db")
	case "mysql":
		err = run(rt, filepath.Join(rt, "bin", "mysqld"), "--no-defaults", "--initialize-insecure", "--basedir="+rt, "--datadir="+data)
	case "pgsql":
		err = run(rt, filepath.Join(rt, "bin", "initdb"), "-D", data, "-U", "postgres", "--auth=trust", "--encoding=UTF8")
	case "valkey":
		err = nil
	default:
		err = errors.New("unknown service " + spec.Name)
	}
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(data, ".cipi-ready"), []byte("ok\n"), 0o600)
}

// Command is how the supervisor runs a service.
func Command(spec ServiceSpec, rt string, p Paths) []string {
	data := filepath.Join(p.Data, spec.Name)
	port := fmt.Sprint(spec.Port)
	switch spec.Name {
	case "mariadb":
		return []string{filepath.Join(rt, "bin", "mariadbd"), "--no-defaults", "--basedir=" + rt, "--datadir=" + data,
			"--socket=" + filepath.Join(p.Run, "mariadb.sock"), "--port=" + port, "--bind-address=127.0.0.1",
			"--character-set-server=utf8mb4", "--lower-case-table-names=0", "--pid-file=" + filepath.Join(p.Run, "mariadb.pid"),
			"--log-error=" + filepath.Join(p.Logs, "mariadb.log")}
	case "mysql":
		return []string{filepath.Join(rt, "bin", "mysqld"), "--no-defaults", "--basedir=" + rt, "--datadir=" + data,
			"--socket=" + filepath.Join(p.Run, "mysql.sock"), "--port=" + port, "--bind-address=127.0.0.1", "--mysqlx=OFF",
			"--character-set-server=utf8mb4", "--lower-case-table-names=0", "--pid-file=" + filepath.Join(p.Run, "mysql.pid")}
	case "pgsql":
		return []string{filepath.Join(rt, "bin", "postgres"), "-D", data, "-k", p.Run, "-p", port, "-c", "listen_addresses=127.0.0.1"}
	case "valkey":
		return []string{filepath.Join(rt, "bin", "valkey-server"), "--port", port, "--bind", "127.0.0.1", "--dir", data, "--save", "", "--appendonly", "no"}
	}
	return nil
}

var dbNameRe = regexp.MustCompile(`^[a-zA-Z0-9_]{1,63}$`)

// CreateDatabase makes a database on a running engine; local users are
// root (MariaDB, MySQL) and postgres, without a password, as on Herd.
func CreateDatabase(spec ServiceSpec, rt string, p Paths, name string) error {
	if !dbNameRe.MatchString(name) {
		return errors.New("use letters, digits and _ for a database name")
	}
	switch spec.Name {
	case "mariadb":
		return run(rt, filepath.Join(rt, "bin", "mariadb"), "--no-defaults", "-S", filepath.Join(p.Run, "mariadb.sock"), "-uroot", "-e", "CREATE DATABASE IF NOT EXISTS `"+name+"` CHARACTER SET utf8mb4")
	case "mysql":
		return run(rt, filepath.Join(rt, "bin", "mysql"), "--no-defaults", "-S", filepath.Join(p.Run, "mysql.sock"), "-uroot", "-e", "CREATE DATABASE IF NOT EXISTS `"+name+"` CHARACTER SET utf8mb4")
	case "pgsql":
		err := run(rt, filepath.Join(rt, "bin", "createdb"), "-h", p.Run, "-p", fmt.Sprint(spec.Port), "-U", "postgres", name)
		if err != nil && strings.Contains(err.Error(), "already exists") {
			return nil
		}
		return err
	}
	return errors.New(spec.Name + " has no databases")
}
