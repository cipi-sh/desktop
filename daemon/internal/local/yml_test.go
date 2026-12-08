package local

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// The example of cipi.sh/cipi-yml.
const example = `version: 1

app:
  php: "8.6"
  aliases: ["www.shop.example.com"]
  www: to-root
  ini: { upload_max_filesize: 50M }

workers:
  horizon: true
  reverb: true

schedule: true
search: true

health:
  url: "https://shop.example.com/up"   # probed every 5 minutes
  rollback_on_unhealthy: true

deploy:
  predeploy_snapshot: true
  node_build: "npm ci && npm run build"
  post:
    - artisan scout:sync-index-settings

env: { required: [STRIPE_KEY, MAIL_HOST] }

databases:
  - name: shop_reports
  - analytics

backup:
  profiles:
    - { name: shop-nightly, scope: all, cron: "0 2 * * *", keep_days: 14, destinations: [s3], encrypt: true }
`

func TestCipiYmlExample(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "cipi.yml"), []byte(example), 0o644)
	y := ReadCipiYml(dir, "")
	if y.Error != "" {
		t.Fatal(y.Error)
	}
	want := CipiYml{Found: true, File: "cipi.yml", PHP: "8.6", Aliases: []string{"www.shop.example.com"}, Ini: map[string]string{"upload_max_filesize": "50M"},
		Horizon: true, Reverb: true, Schedule: true, Search: true, Health: "https://shop.example.com/up", Required: []string{"STRIPE_KEY", "MAIL_HOST"},
		Build: "npm ci && npm run build", Databases: []string{"shop_reports", "analytics"}}
	if !reflect.DeepEqual(y, want) {
		t.Fatalf("got  %+v\nwant %+v", y, want)
	}
	doc, _ := ParseYAML(example)
	profile := doc.(map[string]any)["backup"].(map[string]any)["profiles"].([]any)[0].(map[string]any)
	if profile["cron"] != "0 2 * * *" || profile["keep_days"] != int64(14) || profile["encrypt"] != true {
		t.Fatalf("inline map in a list: %v", profile)
	}
	post := doc.(map[string]any)["deploy"].(map[string]any)["post"].([]any)
	if post[0] != "artisan scout:sync-index-settings" {
		t.Fatalf("list item with a colon-free plain scalar: %v", post)
	}
}

func TestEnvFileFirst(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "cipi.yml"), []byte("app:\n  php: \"8.6\"\n"), 0o644)
	os.WriteFile(filepath.Join(dir, "cipi-staging.yml"), []byte("app:\n  php: '8.5'\n"), 0o644)
	if y := ReadCipiYml(dir, "staging"); y.PHP != "8.5" || y.File != "cipi-staging.yml" {
		t.Fatalf("staging: %+v", y)
	}
	if y := ReadCipiYml(t.TempDir(), ""); y.Found {
		t.Fatal("no file, nothing found")
	}
}
