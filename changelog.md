# Changelog
## 2.2.3
- Added a safety-net to install curl before the opencode package.

## 2.2.2
- Resolved installation bugs.

## 2.2.1

- Bump version for the terminal-cleanup fix commit.
- Remove leftover terminal environment export lines from terminal-launched commands.

## 2.2.0

- Replace npm-based installation with the official OpenCode installer (`curl -fsSL https://opencode.ai/install | bash`).
- Use plain `opencode` commands (no PATH guessing, no OS-specific paths) so the installer-managed command works as Acode resolves it.
- Clear errors for missing curl/bash, installer failure, and post-install verification failure.
- Diagnostics report `command -v`, `HOME`, and `PATH` only.
- Remove leftover terminal environment export lines from terminal-launched commands.

## 2.1.1

- Fix install verification and launch when Node/npm are installed but not discoverable on PATH.
- Locate Node, npm, and the CLI from absolute candidate paths and apk package metadata.
- Add `OpenCode: Diagnose Install` and include diagnostics in failure messages.
- Server launch now uses the resolved CLI path; health check no longer depends on curl.

## 2.1.0

- Replace standalone binary downloader with npm-based installation.
- Install Node.js/npm/curl when missing, then `@opencode/cli` using the correct command for the detected npm version.
- Installer page now streams npm logs with an indeterminate progress state; success is only reported after `opencode --version` succeeds.
- Add embedded OpenCode Web UI backed by a local server on `127.0.0.1:4123`, with per-launch password and auth-token URL.
- Add `OpenCode: Open Web UI`, `OpenCode: Open Terminal TUI`, and `Stop server` actions.
- Uninstall removes both `opencode-ai` and `@opencode/cli` npm packages.

## 2.0.3

- Replace npm installation with the standalone Linux musl OpenCode binary.
- New installer page with download progress, phase status, log output, cancel/retry, and launch button.
- Install/update now verify checksum and staged binary before atomically replacing `~/.opencode/bin/opencode`.
- Legacy npm-global OpenCode packages are removed after a successful binary install.
- Terminal fallback remains when the background executor is unavailable.

## 2.0.2

- Install and update OpenCode 2 via `npm install -g @opencode/cli@latest` (the `opencode-ai` package is legacy v1).
- Uninstall with `npm uninstall -g @opencode/cli`.
- Resolve the command API once and reuse it for registration and removal, so commands cannot leak on unmount.
- Guard the toast module so a missing `toast` cannot abort plugin init.

## 2.0.1

- Auto-install on plugin download: `setPluginInit` now reads `firstInit` flag and calls `autoInstall()`.
- `autoInstall()` prompts user before running `apk add nodejs npm git libc6-compat` + `npm install -g opencode-ai`.
- `autoInstalled` flag prevents duplicate runs on reload.
- Toast feedback on success, skip, or failure fallback.

## 2.0.0

- Fix `t.add is not a function` crash in command registration.
- Use Commands API `addCommand({ name, description, exec })` / `removeCommand(name)` with fallbacks (`commands` -> `registry` -> `acode.addCommand` -> legacy `editor.commands`).
- Harden `registerCommands` / `destroy` with `try/catch` so init can't abort before the side button.
- Fix `getDirectory()` typo: `files/alphine/home` -> `files/alpine/home`.
- Switch install/update/uninstall to npm-only: `npm install -g opencode-ai`, `npm install -g opencode-ai@latest`, `npm uninstall -g opencode-ai`. Removed curl|bash and `~/.opencode` cleanup.
- Register side-button icon via `acode.addIcon()` so it renders on all builds.
- Add `acode.require('toast')` feedback for install/update/uninstall/checkVersion/errors.
- Quote `cd` path and guard unresolvable directories to avoid breakage on paths with spaces.
- Remove unused `baseUrl` property and `getHeader()` dead code.
- Package `changelog.md` + `LICENSE` into `dist.zip`.
- Update docs for npm-only flow and AGPL-3.0 license.

## 1.1.0

- Fixed a bug.
- Added support for both versions of Acode.

## 1.0.0

- Initial release.
