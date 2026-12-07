> **NOTE:** To be able to use OpenCode, use keyboard apps that have Ctrl, Alt and Tab like CodeBoard, Hacker's Keyboard and similar apps.

# OpenCode Alpine Installer for Acode

A plugin to install and manage [OpenCode](https://opencode.ai) on Alpine Linux in Acode mobile editor.

## Features

- One-click OpenCode installation on Alpine Linux
- Check OpenCode version
- Update OpenCode to latest version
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
   - `OpenCode: Install` - Installs OpenCode 2 via npm (`@opencode/cli`) on Alpine Linux
   - `OpenCode: Check Version` - Shows installed OpenCode version
   - `OpenCode: Update` - Updates OpenCode 2 to the latest version via npm
   - `OpenCode: Uninstall` - Removes OpenCode from your device
   - `OpenCode: Show Menu` - Opens interactive menu with all options

## Getting Started

1. Install OpenCode using the **"OpenCode: Install"** command
2. Wait for the terminal to finish (`npm install -g @opencode/cli@latest`)
3. Verify with **"OpenCode: Check Version"**
4. Start using OpenCode in the terminal

## Troubleshooting

- If installation fails, ensure you have an active internet connection
- Make sure Acode's terminal is properly configured
- If `npm install -g @opencode/cli@latest` fails, check that Node.js 18+ and npm are installed: `node --version && npm --version`
- If the side-button icon is missing, reload Acode or reinstall the plugin
- Check the terminal output for any error messages

## Development

### Project Structure

```
opencode-alpine-installer-Acode/
├── src/
│   └── main.ts        # Plugin source code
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