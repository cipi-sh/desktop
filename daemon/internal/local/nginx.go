package local

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	pl "github.com/cipi-sh/cli/pkg/local"
)

// The configuration of nginx and PHP-FPM, written by cipid from the sites:
// the same nginx as the server, one FPM pool per PHP version, and a second
// pool with Xdebug that only the requests asking for it reach.

// Paths of the environment.
type Paths struct {
	Root    string // ~/Library/Application Support/Cipi/local
	Run     string // sockets and pids
	Logs    string
	Conf    string // generated configuration
	Certs   string
	Data    string // databases (on the case-sensitive volume)
	Collect string // the PHP collector (auto_prepend_file)
}

// NewPaths lays out the folders under root.
func NewPaths(root, data string) Paths {
	return Paths{Root: root, Run: filepath.Join(root, "run"), Logs: filepath.Join(root, "logs"), Conf: filepath.Join(root, "conf"),
		Certs: filepath.Join(root, "certs"), Data: data, Collect: filepath.Join(root, "conf", "collector.php")}
}

// Make creates the folders.
func (p Paths) Make() error {
	for _, d := range []string{p.Run, p.Logs, p.Conf, filepath.Join(p.Conf, "sites"), p.Certs, p.Data} {
		if err := os.MkdirAll(d, 0o700); err != nil {
			return err
		}
	}
	return nil
}

// FPMSocket is the socket of a PHP version's pool (debug: the Xdebug one).
func (p Paths) FPMSocket(version string, debug bool) string {
	if debug {
		return filepath.Join(p.Run, "php-"+version+"-debug.sock")
	}
	return filepath.Join(p.Run, "php-"+version+".sock")
}

// NginxConf is the main configuration.
func NginxConf(p Paths, nginxRoot string, httpPort, httpsPort int) string {
	return fmt.Sprintf(`# Written by cipid — changes are overwritten.
worker_processes 2;
pid %[1]s/nginx.pid;
error_log %[2]s/nginx-error.log warn;

events { worker_connections 1024; }

http {
    include %[3]s/conf/mime.types;
    default_type application/octet-stream;
    sendfile on;
    keepalive_timeout 65;
    client_max_body_size 512M;
    server_names_hash_bucket_size 128;
    access_log %[2]s/nginx-access.log;
    fastcgi_read_timeout 600;
    proxy_read_timeout 600;

    # A request that asks for Xdebug (cookie, query or trigger) goes to the debug pool.
    map "$cookie_XDEBUG_SESSION$cookie_XDEBUG_TRIGGER$arg_XDEBUG_SESSION$arg_XDEBUG_SESSION_START$arg_XDEBUG_TRIGGER" $cipi_xdebug {
        ""      0;
        default 1;
    }

    server {
        listen 127.0.0.1:%[4]d default_server;
        listen [::1]:%[4]d default_server;
        server_name _;
        default_type text/html;
        return 404 '<!doctype html><title>No site</title><body style="font:15px system-ui;padding:3rem;color:#444"><h1 style="font-weight:600">No site here</h1><p>Link a folder with <code>cipi-cli local link</code>, or park a directory in Cipi → Local.</p>';
    }

    include %[5]s/sites/*.conf;
}
`, p.Run, p.Logs, nginxRoot, httpPort, p.Conf)
}

// SiteConf is the server blocks of one site.
func SiteConf(p Paths, s pl.Site, yml CipiYml, cert, key string, httpPort, httpsPort int, upstreamPort int) string {
	names := append([]string{s.Domain, "*." + s.Domain}, s.Aliases...)
	root := DocRoot(s.Path, s.Kind)
	var b strings.Builder
	fmt.Fprintf(&b, "# %s — %s (%s)\n", s.Domain, s.Path, s.Kind)
	listen80 := fmt.Sprintf("    listen 127.0.0.1:%d;\n    listen [::1]:%d;\n", httpPort, httpPort)
	listen443 := fmt.Sprintf("    listen 127.0.0.1:%d ssl;\n    listen [::1]:%d ssl;\n    http2 on;\n    ssl_certificate %s;\n    ssl_certificate_key %s;\n", httpsPort, httpsPort, cert, key)

	body := siteBody(p, s, yml, root, upstreamPort)
	if s.Secure {
		fmt.Fprintf(&b, "server {\n%s    server_name %s;\n    return 301 https://$host$request_uri;\n}\n\n", listen80, strings.Join(names, " "))
		fmt.Fprintf(&b, "server {\n%s    server_name %s;\n%s}\n", listen443, strings.Join(names, " "), body)
	} else {
		fmt.Fprintf(&b, "server {\n%s    server_name %s;\n%s}\n", listen80, strings.Join(names, " "), body)
	}
	return b.String()
}

func siteBody(p Paths, s pl.Site, yml CipiYml, root string, upstreamPort int) string {
	var b strings.Builder
	fmt.Fprintf(&b, "    root %s;\n    index index.php index.html;\n    charset utf-8;\n", ngxQuote(root))
	fmt.Fprintf(&b, "    access_log %s/%s-access.log;\n    error_log %s/%s-error.log;\n", p.Logs, s.Name, p.Logs, s.Name)
	if s.Kind == "node" && upstreamPort > 0 {
		fmt.Fprintf(&b, "    location / {\n        proxy_pass http://127.0.0.1:%d;\n        proxy_http_version 1.1;\n        proxy_set_header Upgrade $http_upgrade;\n        proxy_set_header Connection \"upgrade\";\n        proxy_set_header Host $host;\n        proxy_set_header X-Forwarded-Proto $scheme;\n    }\n", upstreamPort)
		return b.String()
	}
	if s.PHP == "" {
		b.WriteString("    location / { try_files $uri $uri/ /index.html; }\n")
		return b.String()
	}
	if s.Kind == "wordpress" {
		b.WriteString("    location / { try_files $uri $uri/ /index.php?$args; }\n")
	} else {
		b.WriteString("    location / { try_files $uri $uri/ /index.php?$query_string; }\n")
	}
	b.WriteString("    location = /favicon.ico { access_log off; log_not_found off; }\n    location ~ /\\.(?!well-known).* { deny all; }\n")
	fmt.Fprintf(&b, "    location ~ \\.php$ {\n        set $cipi_fpm unix:%s;\n        if ($cipi_xdebug) { set $cipi_fpm unix:%s; }\n        fastcgi_pass $cipi_fpm;\n", p.FPMSocket(s.PHP, false), p.FPMSocket(s.PHP, true))
	b.WriteString("        fastcgi_split_path_info ^(.+\\.php)(/.+)$;\n        include fastcgi_params;\n        fastcgi_param SCRIPT_FILENAME $realpath_root$fastcgi_script_name;\n        fastcgi_param DOCUMENT_ROOT $realpath_root;\n        fastcgi_param HTTPS $https if_not_empty;\n")
	fmt.Fprintf(&b, "        fastcgi_param CIPI_SITE %s;\n", ngxQuote(s.Name))
	if len(yml.Ini) > 0 {
		// app.ini of cipi.yml, per site: PHP_VALUE takes the settings PHP lets a directory change.
		keys := make([]string, 0, len(yml.Ini))
		for k := range yml.Ini {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		var vals []string
		for _, k := range keys {
			vals = append(vals, k+"="+yml.Ini[k])
		}
		fmt.Fprintf(&b, "        fastcgi_param PHP_VALUE %s;\n", ngxQuote(strings.Join(vals, "\n")))
	}
	b.WriteString("        fastcgi_buffers 16 16k;\n        fastcgi_buffer_size 32k;\n    }\n")
	return b.String()
}

// ngxQuote writes a string for nginx: double quotes, with \\, \" and \n escaped.
func ngxQuote(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `"`, `\"`, "\n", `\n`)
	return `"` + r.Replace(s) + `"`
}

// FPMConf is php-fpm.conf of one PHP version: the pool, and the debug pool.
func FPMConf(p Paths, version, phpRoot string) string {
	xdebug := filepath.Join(phpRoot, "lib", "extensions", "xdebug.so")
	pool := func(name string, debug bool) string {
		extra := ""
		if debug {
			if _, err := os.Stat(xdebug); err == nil {
				extra = fmt.Sprintf("php_admin_value[zend_extension] = %s\nphp_admin_value[xdebug.mode] = debug,develop\nphp_admin_value[xdebug.start_with_request] = trigger\nphp_admin_value[xdebug.client_host] = 127.0.0.1\nphp_admin_value[xdebug.client_port] = 9003\n", xdebug)
			}
		}
		return fmt.Sprintf(`[%s]
listen = %s
listen.mode = 0660
pm = ondemand
pm.max_children = 12
pm.process_idle_timeout = 30s
clear_env = no
catch_workers_output = yes
php_admin_value[error_log] = %s/php-%s.log
php_admin_value[memory_limit] = 512M
php_admin_value[upload_max_filesize] = 512M
php_admin_value[post_max_size] = 512M
php_value[auto_prepend_file] = %s
%s`, name, p.FPMSocket(version, debug), p.Logs, version, p.Collect, extra)
	}
	return fmt.Sprintf("; Written by cipid — changes are overwritten.\n[global]\npid = %s/php-fpm-%s.pid\nerror_log = %s/php-fpm-%s.log\ndaemonize = no\n\n%s\n%s",
		p.Run, version, p.Logs, version, pool("cipi", false), pool("cipi-debug", true))
}
