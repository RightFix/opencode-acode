export const RUNTIME_PATH_BOOTSTRAP = 'export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:$PATH"';

export const NPM_PATH_COMMAND = [
  RUNTIME_PATH_BOOTSTRAP,
  'NPM_BIN=""',
  'for candidate in "$HOME/.local/bin/npm" "/usr/local/bin/npm" "/usr/bin/npm"; do',
  '  if [ -x "$candidate" ]; then NPM_BIN="$candidate"; break; fi',
  'done',
  'if [ -z "$NPM_BIN" ]; then NPM_BIN="$(command -v npm 2>/dev/null || true)"; fi',
  'if [ -z "$NPM_BIN" ]; then NPM_BIN="$(apk info -L npm 2>/dev/null | grep "/bin/npm$" | head -n 1)"; fi',
  'PREFIX=""',
  'if [ -n "$NPM_BIN" ]; then PREFIX="$("$NPM_BIN" prefix -g 2>/dev/null)"; fi',
  'ROOT=""',
  'if [ -n "$NPM_BIN" ]; then ROOT="$("$NPM_BIN" root -g 2>/dev/null)"; fi',
  'if [ -z "$PREFIX" ] && [ -n "$ROOT" ]; then PREFIX="$(dirname "$(dirname "$ROOT")")"; fi',
  '[ -n "$PREFIX" ] || PREFIX=/usr',
  'BIN_DIR="$PREFIX/bin"',
  'export PATH="$HOME/.local/bin:$BIN_DIR:/usr/local/bin:/usr/bin:$PATH"',
].join('\n');

export const PATH_EXPORT_COMMAND = NPM_PATH_COMMAND;

export const RUNTIME_CHECK_COMMAND = [
  NPM_PATH_COMMAND,
  'NODE_BIN=""',
  'for candidate in "$HOME/.local/bin/node" "/usr/local/bin/node" "/usr/bin/node"; do',
  '  if [ -x "$candidate" ]; then NODE_BIN="$candidate"; break; fi',
  'done',
  'if [ -z "$NODE_BIN" ]; then NODE_BIN="$(command -v node 2>/dev/null || true)"; fi',
  'if [ -z "$NODE_BIN" ]; then NODE_BIN="$(apk info -L nodejs 2>/dev/null | grep "/bin/node$" | head -n 1)"; fi',
  'if [ -n "$NODE_BIN" ] && [ -n "$NPM_BIN" ]; then "$NPM_BIN" --version; else false; fi',
].join('\n');

export function binaryPathSnippet(binary: string): string {
  return [
    NPM_PATH_COMMAND,
    `BIN=""`,
    `for candidate in "$HOME/.local/bin/${binary}" "/usr/local/bin/${binary}" "/usr/bin/${binary}" "$BIN_DIR/${binary}"; do`,
    '  if [ -x "$candidate" ]; then BIN="$candidate"; break; fi',
    'done',
    `if [ -z "$BIN" ]; then BIN="$(command -v ${binary} 2>/dev/null || true)"; fi`,
    '',
  ].join('\n');
}

export function buildVersionCommand(binary: string): string {
  return [
    binaryPathSnippet(binary),
    'if [ -n "$BIN" ]; then "$BIN" --version 2>/dev/null | head -n 1; fi',
  ].join('\n');
}

export function buildRunCommand(binary: string, args: string): string {
  return [
    binaryPathSnippet(binary),
    'if [ -z "$BIN" ]; then echo "not found"; exit 1; fi',
    `"$BIN" ${args}`,
  ].join('\n');
}

export function buildDiagnosticsCommand(binary: string): string {
  return [
    RUNTIME_PATH_BOOTSTRAP,
    'echo "apk nodejs: $(apk info -e nodejs 2>/dev/null || echo not-installed)"',
    'echo "apk npm: $(apk info -e npm 2>/dev/null || echo not-installed)"',
    `echo "which ${binary}: $(command -v ${binary} 2>/dev/null || echo not-found)"`,
    NPM_PATH_COMMAND,
    'NODE_BIN=""',
    'for candidate in "$HOME/.local/bin/node" "/usr/local/bin/node" "/usr/bin/node"; do',
    '  if [ -x "$candidate" ]; then NODE_BIN="$candidate"; break; fi',
    'done',
    'if [ -z "$NODE_BIN" ]; then NODE_BIN="$(command -v node 2>/dev/null || true)"; fi',
    'if [ -z "$NODE_BIN" ]; then NODE_BIN="$(apk info -L nodejs 2>/dev/null | grep "/bin/node$" | head -n 1)"; fi',
    'if [ -n "$NODE_BIN" ]; then echo "node: $("$NODE_BIN" --version 2>/dev/null || echo unavailable)"; else echo "node: unavailable"; fi',
    'if [ -n "$NPM_BIN" ]; then echo "npm: $("$NPM_BIN" --version 2>/dev/null || echo unavailable)"; else echo "npm: unavailable"; fi',
    'echo "npm prefix: $PREFIX"',
    'echo "npm root: $("$NPM_BIN" root -g 2>/dev/null || echo unavailable)"',
    'echo "PATH: $PATH"',
    binaryPathSnippet(binary),
    'echo "binary: ${BIN:-not-found}"',
    'if [ -n "$BIN" ]; then ls -l "$BIN"; "$BIN" --version 2>&1 | head -n 5; fi',
  ].join('\n');
}
