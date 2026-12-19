# OpenCode for Acode

A plugin to install, launch, and use [OpenCode](https://opencode.ai) inside Acode. It installs OpenCode with the official installer, then embeds OpenCode's own Web UI in an in-editor page. The terminal TUI remains available as a fallback.

## Features

- Official installer: downloads and installs OpenCode via `curl -fsSL https://opencode.ai/install | bash`
- Embedded OpenCode Web UI: real OpenCode app served locally and displayed in an Acode page
- Terminal TUI fallback: open the classic `opencode` terminal session
- Local server lifecycle: start, stop, restart from the menu
- Project-aware launch: opens in the active file's project directory when possible

## Installation

1. Download `dist.zip` from [Releases](https://github.com/RightFix/opencode-acode/releases).
2. In Acode: **Settings > Plugins > Add Plugin**.
3. Select `dist.zip` and confirm.

## Usage

**Main menu** - tap the OpenCode side button to open the Web UI (starts the local server if needed).

**Commands** (Command Palette):
- `OpenCode: Open Web UI` - start/open the embedded OpenCode app
- `OpenCode: Open Terminal TUI` - open the terminal fallback
- `OpenCode: Check Version` - show the installed version
- `OpenCode: Install` - run the official OpenCode installer
- `OpenCode: Diagnose Install` - show curl/command/PATH diagnostics
- `OpenCode: Update` - re-run the official installer
- `OpenCode: Uninstall` - stop the server and remove the opencode command
- `OpenCode: Show Menu` - all actions

## How It Works

This plugin does not bundle the OpenCode binary. It uses the official install command:

```bash
curl -fsSL https://opencode.ai/install | bash
```

The installer places `opencode` on your PATH. The plugin then runs:

- `opencode --version` to verify installation
- `opencode serve --port 4123 --hostname 127.0.0.1` to host the Web UI locally
- `opencode` in a terminal session for the TUI

## Development

```bash
npm install
npm run build
```

`npm run build` builds the plugin and creates `dist.zip`.

## License

AGPL-3.0 - see [LICENSE](LICENSE).
