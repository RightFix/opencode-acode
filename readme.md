> **NOTE:** To be able to use OpenCode, use keyboard apps that have Ctrl, Alt and Tab like CodeBoard, Hacker's Keyboard and similar apps for the terminal TUI. The embedded Web UI works without them.

# OpenCode for Acode

A plugin to install, launch, and use [OpenCode](https://opencode.ai) inside Acode. It installs OpenCode through npm, then embeds OpenCode's own Web UI in an in-editor page. The terminal TUI remains available as a fallback.

## Features

- npm-based installation: installs Node.js/npm when needed, then `@opencode/cli`
- Live install log page with cancel/retry and verification
- Embedded OpenCode Web UI (local server on `127.0.0.1:4123`)
- Terminal TUI fallback
- Check version, update, uninstall, and server stop controls

## Requirements

- Acode editor (v290+)
- Acode terminal / Executor support
- Internet connection for installation and AI providers

## Installation

### Option 1: Plugin store

1. Open Acode
2. Go to **Settings > Plugins**
3. Search for **OpenCode**
4. Tap **Install**

### Option 2: Local ZIP

1. Download `dist.zip` from the releases or build from source
2. Open Acode
3. Go to **Settings > Plugins**
4. Click the **+** icon
5. Select **LOCAL** and choose the downloaded `dist.zip` file

## Usage

Access the plugin from the command palette (`Ctrl+Shift+P`) or the side button:

- `OpenCode: Open Web UI` - start the local server and embed OpenCode's Web UI
- `OpenCode: Open Terminal TUI` - open OpenCode in the terminal
- `OpenCode: Install` - install Node.js/npm if needed, then install `@opencode/cli` with npm
- `OpenCode: Check Version` - show installed OpenCode version
- `OpenCode: Update` - run `npm install -g @opencode/cli@latest`
- `OpenCode: Uninstall` - stop the server and remove npm packages
- `OpenCode: Show Menu` - show all actions

## Getting Started

1. Run **OpenCode: Install** (or accept the first-run prompt)
2. Watch the install log until verification completes
3. Tap **Open OpenCode** or use the side button to open the Web UI
4. Connect a provider in OpenCode and start a session

## Troubleshooting

- If installation fails, check your internet connection and read the install log
- If npm blocks lifecycle scripts, the plugin automatically uses `--allow-scripts=@opencode/cli` on npm 11.16.0+
- If the Web UI does not load, try **OpenCode: Open Terminal TUI**
- If the server will not start, use **OpenCode: Show Menu > Stop server**, then reopen
- If install commands fail manually:
  ```sh
  apk add --no-cache nodejs npm curl
  npm install -g --allow-scripts=@opencode/cli @opencode/cli
  ```

## Development

### Project Structure

```
opencode-alpine-installer-Acode/
├── src/
│   ├── main.ts              # plugin lifecycle, commands, side button
│   ├── installer.ts         # npm install/update/uninstall orchestration
│   ├── server.ts            # local OpenCode server lifecycle + auth URL
│   ├── ui/installPage.ts    # install progress/log page
│   └── ui/opencodePage.ts   # embedded Web UI page
├── plugin.json
├── package.json
├── esbuild.config.mjs
├── icon.png
├── readme.md
├── changelog.md
├── LICENSE
└── dist.zip
```

### Build Commands

- `npm run build` - build the plugin and create `dist.zip`
- `npm run dev` - development mode with file watching

## License

AGPL-3.0
