#!/bin/sh
set -eu
set -f

APP=opencode
HOME_DIR=${HOME:-/root}
INSTALL_DIR=$HOME_DIR/.opencode/bin
TMP_ROOT=${TMPDIR:-/tmp}
WORK=$(mktemp -d "$TMP_ROOT/opencode-acode.XXXXXX")

cleanup() {
  rm -rf "$WORK"
}
trap cleanup 0 INT TERM HUP

phase() {
  printf 'OC_PHASE %s\n' "$1"
}

fail() {
  printf 'OC_ERROR %s\n' "$1"
  exit 1
}

log() {
  printf '%s\n' "$*"
}

phase preparing
if ! command -v curl >/dev/null 2>&1 || ! command -v tar >/dev/null 2>&1; then
  log "Installing download tools (curl/tar)..."
  apk add --no-cache curl tar ca-certificates || fail "Could not install curl/tar with apk"
fi

ARCH=$(uname -m)
case "$ARCH" in
  aarch64|arm64)
    TARGET=linux-arm64-musl
    ;;
  x86_64|amd64)
    TARGET=linux-x64-musl
    if ! grep -qwi avx2 /proc/cpuinfo 2>/dev/null; then
      TARGET=linux-x64-baseline-musl
    fi
    ;;
  *)
    fail "Unsupported architecture: $ARCH"
    ;;
esac

FILE="opencode-$TARGET.tar.gz"
log "Fetching release metadata..."
curl -fsSL -o "$WORK/metadata.json" https://opencode.ai/update/api/latest/cli/opencode/ || fail "Could not fetch OpenCode release metadata"
META=$(tr -d '\n\r' < "$WORK/metadata.json")
URL=$(printf %s "$META" | sed -n "s/.*\"$FILE\":{\"url\":\"\([^\"]*\)\".*/\1/p")
SHA=$(printf %s "$META" | sed -n "s/.*\"$FILE\":{[^}]*\"sha256\":\"\([^\"]*\)\".*/\1/p")
TOTAL=$(printf %s "$META" | sed -n "s/.*\"$FILE\":{[^}]*\"size\":\([0-9][0-9]*\).*/\1/p")
VERSION=$(printf %s "$META" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')
case "$URL" in
  https://*) ;;
  *) fail "Could not resolve the OpenCode download URL" ;;
esac
case "$TOTAL" in
  ''|*[!0-9]*) TOTAL=0 ;;
esac
log "OpenCode $VERSION ($TARGET)"

phase downloading
ARCHIVE="$WORK/$FILE"
curl -fsSL -o "$ARCHIVE" "$URL" &
CURL_PID=$!
while kill -0 "$CURL_PID" 2>/dev/null; do
  BYTES=$(ls -ln "$ARCHIVE" 2>/dev/null | awk '{print $5}')
  case "$BYTES" in
    ''|*[!0-9]*) BYTES=0 ;;
  esac
  printf 'OC_PROGRESS %s %s\n' "$BYTES" "$TOTAL"
  sleep 1
done
if ! wait "$CURL_PID"; then
  fail "Download failed"
fi
BYTES=$(ls -ln "$ARCHIVE" 2>/dev/null | awk '{print $5}')
case "$BYTES" in
  ''|*[!0-9]*) BYTES=0 ;;
esac
printf 'OC_PROGRESS %s %s\n' "$BYTES" "$TOTAL"

if [ -n "$SHA" ] && command -v sha256sum >/dev/null 2>&1; then
  phase verifying
  ACTUAL=$(sha256sum "$ARCHIVE" | awk '{print $1}')
  if [ "$ACTUAL" != "$SHA" ]; then
    fail "Download checksum mismatch"
  fi
fi

phase extracting
mkdir -p "$WORK/extract" "$INSTALL_DIR"
tar -xzf "$ARCHIVE" -C "$WORK/extract"

BINARY=""
for CANDIDATE in "$WORK/extract/opencode" "$WORK/extract/package/bin/opencode"; do
  if [ -f "$CANDIDATE" ]; then
    BINARY=$CANDIDATE
    break
  fi
done
if [ -z "$BINARY" ]; then
  BINARY=$(find "$WORK/extract" -type f -name opencode | head -n 1)
fi
if [ -z "$BINARY" ] || [ ! -f "$BINARY" ]; then
  fail "OpenCode binary was not found in the downloaded archive"
fi

phase verifying
STAGED="$INSTALL_DIR/.opencode.new.$$"
rm -f "$STAGED"
cp "$BINARY" "$STAGED"
chmod 755 "$STAGED"
if ! "$STAGED" --version > "$WORK/version.txt" 2>&1; then
  fail "Downloaded binary failed verification"
fi
VERSION_OUT=$(head -n 1 "$WORK/version.txt")
case "$VERSION_OUT" in
  *[![:space:]]*) ;;
  *) fail "Downloaded binary returned no version" ;;
esac
mv "$STAGED" "$INSTALL_DIR/opencode"
chmod 755 "$INSTALL_DIR/opencode"

printf '%s\n' '#!/bin/sh' 'exec "$(dirname "$0")/opencode" "$@"' > "$INSTALL_DIR/opencode2"
chmod 755 "$INSTALL_DIR/opencode2"

PROFILE="$HOME_DIR/.profile"
touch "$PROFILE" 2>/dev/null || true
if [ -f "$PROFILE" ] && ! grep -Fq '.opencode/bin' "$PROFILE" 2>/dev/null; then
  printf '\n# opencode\nexport PATH="%s:$PATH"\n' "$INSTALL_DIR" >> "$PROFILE" 2>/dev/null || true
fi

if command -v npm >/dev/null 2>&1; then
  for PKG in @opencode/cli @opencode-ai/cli; do
    if npm list -g "$PKG" >/dev/null 2>&1; then
      log "Removing legacy npm-installed OpenCode package $PKG..."
      npm uninstall -g "$PKG" >/dev/null 2>&1 || true
    fi
  done
fi

printf 'OC_VERSION %s\n' "$VERSION_OUT"
printf 'OC_DONE\n'
