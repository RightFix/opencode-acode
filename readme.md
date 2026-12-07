> **NOTE:** To be able to use OpenCode, use keyboard apps that have Ctrl, Alt and Tab like CodeBoard, Hacker's Keyboard and similar apps.

# OpenCode Alpine Installer for Acode

A plugin to install and manage [OpenCode](https://opencode.ai) on Alpine Linux in Acode mobile editor.

## Features

- Standalone OpenCode binary installation on Alpine Linux (no Node.js/npm)
- Installer page with real download progress, phase status, and log
- Check OpenCode version
- Update OpenCode to the latest standalone binary
- Uninstall OpenCode

## Requirements

- Acode editor (v290+)
- Acode's built-in terminal (Alpine Linux environment)
- Internet connection

## Installation

### Option 1: Download Pre-built Plugin

1. Download `dist.zip` from the releases or build from source
2. Open Acode
3. Go to **Settings > Plugins**
4. Click the **+** icon
5. Select **LOCAL** and choose the downloaded `dist.zip` file

### Option 2: Build from Source

1. Clone the repository:
   ```bash
   git clone https://github.com/RightFix/opencode-acode
   cd opencode-acode
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Build the plugin:
   ```bash
   npm run build
   ```

4. The `dist.zip` file will be created in the project directory

5. Transfer `dist.zip` to your phone and install in Acode

## Usage

After installation, access the plugin via:

1. **Command Palette** (Ctrl+Shift+P) - Search for "OpenCode"

2. **Commands available:**
   - `OpenCode: Install` - Installs the standalone OpenCode binary on Alpine Linux with a progress page
   - `OpenCode: Check Version` - Shows installed OpenCode version
   - `OpenCode: Update` - Updates OpenCode to the latest standalone binary
   - `OpenCode: Uninstall` - Removes OpenCode from your device
   - `OpenCode: Show Menu` - Opens interactive menu with all options

## Getting Started

1. Install OpenCode using the **"OpenCode: Install"** command
2. Watch the download progress on the installer page
3. Verify with **"OpenCode: Check Version"**
4. Start using OpenCode from the installer's **Open OpenCode** button, the side button, or a terminal

## Troubleshooting

- If installation fails, ensure you have an active internet connection
- If the progress page cannot run in the background, the installer falls back to a visible terminal
- Download tools (`curl`/`tar`) are installed automatically with `apk` when missing
- If the side-button icon is missing, reload Acode or reinstall the plugin
- Check the terminal output for any error messages

## Development

### Project Structure

```
opencode-alpine-installer-Acode/
├── src/
│   ├── main.ts            # Plugin lifecycle, commands, side button
│   ├── installer.ts       # Standalone binary installer (Executor)
│   ├── installer.sh       # POSIX sh download/extract/verify script
│   └── ui/
│       └── installPage.ts # Download progress page
├── plugin.json        # Plugin configuration
├── package.json       # NPM dependencies
├── esbuild.config.mjs # Build configuration
├── icon.png           # Plugin icon
├── readme.md          # Documentation
├── changelog.md       # Version history
├── LICENSE            # AGPL-3.0 license
└── dist.zip           # Built plugin (for distribution)
```

### Build Commands

- `npm run build` - Build the plugin and create dist.zip
- `npm run dev` - Development mode with file watching

## License

AGPL-3.0