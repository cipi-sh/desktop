# Shared by the recipes: where to build, where the archive goes, how it is named.
set -euo pipefail
OUT="${OUT:-$PWD/dist}"
WORK="${WORK:-$PWD/work}"
mkdir -p "$OUT" "$WORK"
pack() { # pack <name> <series> <dir>: dir becomes <name>-<series>-darwin-arm64.tar.gz, with VERSION
  local name="$1" series="$2" dir="$3" file="$1-$2-darwin-arm64.tar.gz"
  tar -C "$dir" -czf "$OUT/$file" .
  shasum -a 256 "$OUT/$file" | awk '{print $1}' > "$OUT/$file.sha256"
  echo "packed $file ($(cat "$dir/VERSION"))"
}
