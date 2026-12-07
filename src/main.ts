import plugin from '../plugin.json';
import { BinaryInstaller, buildInstallScript, buildUninstallScript, getExecutor } from './installer';
import { InstallPageUI, type InstallMode, type PageLike, type ActionStackLike } from './ui/installPage';

interface AcodeAlert {
  (title: string, message: string): void;
}

interface AcodeConfirm {
  (title: string, message: string): Promise<boolean>;
}

interface AcodeSelect {
  (title: string, options: string[]): Promise<string | null>;
}

interface Terminal {
  id: string;
}

interface TerminalModule {
  create(options: { name: string }): Promise<Terminal>;
  write(id: string, content: string): Promise<void>;
}

interface AcodeCommand {
  name: string;
  description: string;
  exec: (view?: unknown, args?: unknown) => void | Promise<void>;
}

interface CommandApi {
  add: (cmd: AcodeCommand) => void;
  remove: (name: string) => void;
}

interface EditorManager {
  isCodeMirror: boolean;
  activeFile?: { path?: string; filename?: string } | null;
  on(event: string, callback: () => void): void;
  off(event: string, callback: () => void): void;
  editor: EditorCommands;
  getActiveFile?: () => { path?: string; filename?: string } | null;
}

interface EditorCommands {
  commands: {
    addCommand: (cmd: AcodeCommand) => void;
    removeCommand: (name: string) => void;
  };
  activeFile?: { path?: string; filename?: string } | null;
  on(event: string, callback: () => void): void;
  off(event: string, callback: () => void): void;
}

interface CommandsModule {
  addCommand?: (cmd: AcodeCommand) => void;
  removeCommand?: (name: string) => void;
  registry?: {
    add: (cmd: AcodeCommand) => void;
    remove: (name: string) => void;
  };
}

interface AcodeModule {
  require: (module: string) => unknown;
  addCommand?: (cmd: AcodeCommand) => void;
  removeCommand?: (name: string) => void;
  addIcon?: (name: string, src: string) => void;
  toast?: Toast;
  setPluginInit: (id: string, initFn: (baseUrl: string, $page: unknown, ctx: { cacheFileUrl: string; cacheFile: unknown; firstInit: boolean }) => Promise<void>) => void;
  setPluginUnmount: (id: string, unmountFn: () => void) => void;
}

interface Toast {
  (message: string, duration?: number): void;
}

let toast: Toast | undefined;

let acode: AcodeModule;
let editorManager: EditorManager;
let alert: AcodeAlert;
let confirm: AcodeConfirm;
let select: AcodeSelect;
let terminal: TerminalModule;

class OpenCodeAlpinePlugin {
  private sideBtn: { show: () => void; hide: () => void } | null = null;
  private autoInstalled = false;
  private commandApi: CommandApi | null = null;
  private registeredCommands: AcodeCommand[] = [];
  private installer = new BinaryInstaller();
  private installPage: InstallPageUI | null = null;
  private providedPage: PageLike | null = null;
  private installMode: InstallMode = 'install';
  private installing = false;

  async init(firstInit = false, page: PageLike | null = null): Promise<void> {
    const win = window as Window & { acode?: AcodeModule; editorManager?: EditorManager };
    acode = win.acode as AcodeModule;
    editorManager = win.editorManager as EditorManager;
    this.providedPage = page;
    
    alert = acode.require('alert') as AcodeAlert;
    confirm = acode.require('confirm') as AcodeConfirm;
    select = acode.require('select') as AcodeSelect;
    terminal = acode.require('terminal') as TerminalModule;
    try {
      toast = acode.require('toast') as Toast | undefined;
    } catch {
      toast = undefined;
    }

    this.registerCommands();
    this.installPage = this.createInstallPage();
    this.setupSideButton();

    if (firstInit) {
      this.autoInstall();
    }
  }

  private getDirectory(filePath: string): string | null {
    const parts = filePath.split('/');
    parts.pop();
    let newPath = parts.join('/') || '/';
    if (newPath.includes('files/alpine/home')) {
      const paths = newPath.split('files/alpine/home')
      newPath = paths[1] || ''
    }
    else {
      const paths = newPath.split('storage/emulated/0')
      newPath = `../sdcard${paths[1]}`
    }
    return newPath
  }

  private setupSideButton(): void {
    const SideButton = acode.require('sideButton') as (options: {
      text: string;
      icon: string;
      onclick: () => void | Promise<void>;
      backgroundColor?: string;
      textColor?: string;
    }) => { show: () => void; hide: () => void };

    // Register the side-button icon so it renders on all Acode builds
    try {
      const iconName = 'opencode-icon';
      if (typeof acode.addIcon === 'function') {
        acode.addIcon(iconName, 'https://opencode.ai/favicon.svg');
      }
    } catch { /* icon registration is optional */ }

    const runOpenCode = async () => {
      const version = await this.installer.getInstalledVersion().catch(() => null);
      if (!version && getExecutor()) {
        let confirmed = false;
        try {
          confirmed = await confirm('OpenCode is not installed', 'Install the standalone OpenCode binary now?');
        } catch { /* cancelled */ }
        if (confirmed) void this.showInstaller('install');
        return;
      }
      await this.launchOpenCode();
    };

    this.sideBtn = SideButton({
      text: 'OpenCode',
      icon: 'opencode-icon',
      onclick: runOpenCode,
      backgroundColor: '#4CAF50',
      textColor: '#fff',
    });

    this.sideBtn.show();
  }

  private createInstallPage(): InstallPageUI | null {
    let page: PageLike | null = this.providedPage;
    if (!page) {
      try {
        const factory = acode.require('page') as ((title: string) => PageLike) | undefined;
        if (typeof factory === 'function') {
          page = factory('Install OpenCode');
          try { document.body.appendChild(page as unknown as Node); } catch { /* page may already be connected */ }
        }
      } catch { /* page API unavailable */ }
    }
    if (!page) return null;

    let actionStack: ActionStackLike | null = null;
    try {
      actionStack = acode.require('actionStack') as ActionStackLike;
    } catch { /* back handling is optional */ }

    return new InstallPageUI(page, actionStack, {
      onCancel: () => this.installer.cancel(),
      onBack: async () => {
        if (!this.installer.isRunning()) {
          this.installPage?.hide();
          return;
        }
        let confirmed = false;
        try {
          confirmed = await confirm('Cancel installation?', 'The download will stop and no changes will be installed.');
        } catch { /* cancelled */ }
        if (confirmed) {
          await this.installer.cancel();
          this.installPage?.hide();
        }
      },
      onClose: () => this.installPage?.hide(),
      onLaunch: async () => {
        this.installPage?.hide();
        await this.launchOpenCode();
      },
      onRetry: () => this.runInstaller(this.installMode),
    });
  }

  private async launchOpenCode(): Promise<void> {
    const file = editorManager.activeFile as { path?: string; uri?: string; location?: string } | null;
    const filePath = file?.path ?? file?.uri ?? file?.location ?? '';

    if (!filePath && editorManager.editor) {
      const editorView = editorManager.editor as { state?: { doc?: { toString?: () => string } } };
      if (editorView.state?.doc?.toString) {
        alert('OpenCode', 'Editor active but no file path.');
        const term = await terminal.create({ name: 'OpenCode' });
        await terminal.write(term.id, 'export PATH="$HOME/.opencode/bin:$PATH"\r\n');
        await terminal.write(term.id, "opencode\r\n");
        return;
      }
    }

    if (!filePath) {
      alert('OpenCode', 'No file open.');
      return;
    }

    const dir = this.getDirectory(filePath);
    if (!dir) {
      alert('OpenCode', 'Could not determine a directory for this file.');
      return;
    }

    try {
      const term = await terminal.create({ name: 'OpenCode' });
      await terminal.write(term.id, 'export PATH="$HOME/.opencode/bin:$PATH"\r\n');
      // Quote path so spaces/special characters do not break cd
      await terminal.write(term.id, `cd "${dir}"\r\n`);
      await terminal.write(term.id, "opencode\r\n");
    } catch (e) {
      alert('Error', String(e));
    }
  }

  /** Resolve the command API once and reuse it for both registration and removal. */
  private getCommands(): CommandApi | null {
    if (this.commandApi) return this.commandApi;

    try {
      const cmds = acode.require('commands') as CommandsModule | null | undefined;
      if (cmds && typeof cmds.addCommand === 'function' && typeof cmds.removeCommand === 'function') {
        this.commandApi = {
          add: (cmd) => cmds.addCommand!(cmd),
          remove: (name) => cmds.removeCommand!(name),
        };
        return this.commandApi;
      }
      if (cmds?.registry && typeof cmds.registry.add === 'function') {
        this.commandApi = {
          add: (cmd) => cmds.registry!.add(cmd),
          remove: (name) => cmds.registry!.remove(name),
        };
        return this.commandApi;
      }
    } catch { /* module missing on legacy builds, fall through */ }

    try {
      if (typeof acode.addCommand === 'function' && typeof acode.removeCommand === 'function') {
        this.commandApi = {
          add: (cmd) => acode.addCommand!(cmd),
          remove: (name) => acode.removeCommand!(name),
        };
        return this.commandApi;
      }
    } catch { /* fall through */ }

    const editorCommands = editorManager?.editor?.commands;
    if (editorCommands && typeof editorCommands.addCommand === 'function') {
      this.commandApi = {
        add: (cmd) => editorCommands.addCommand(cmd),
        remove: (name) => editorCommands.removeCommand(name),
      };
      return this.commandApi;
    }

    return null;
  }

  registerCommands(): void {
    const commands = this.getCommands();
    if (!commands) return;

    this.registeredCommands = [
      { name: 'opencode-install', description: 'OpenCode: Install', exec: () => this.installOpenCode() },
      { name: 'opencode-version', description: 'OpenCode: Check Version', exec: () => this.checkVersion() },
      { name: 'opencode-update', description: 'OpenCode: Update', exec: () => this.updateOpenCode() },
      { name: 'opencode-uninstall', description: 'OpenCode: Uninstall', exec: () => this.uninstallOpenCode() },
      { name: 'opencode-menu', description: 'OpenCode: Show Menu', exec: () => this.showMenu() },
    ];

    try {
      this.registeredCommands.forEach(cmd => commands.add(cmd));
    } catch (e) { console.error('OpenCode: command registration failed', e); }
  }

  /** Auto-install on first plugin download (ask user first). */
  private async autoInstall(): Promise<void> {
    if (this.autoInstalled) return;
    this.autoInstalled = true;
    try {
      const confirmed = await confirm('Welcome!', 'OpenCode is not installed. Install the standalone binary now?');
      if (!confirmed) {
        toast?.('OpenCode install skipped. Use OpenCode: Install anytime.');
        return;
      }
      await this.showInstaller('install');
    } catch (e) {
      toast?.('Auto-install failed. Use OpenCode: Install manually.');
    }
  }

  async showMenu(): Promise<void> {
    const options = ['Install OpenCode', 'Check version', 'Update', 'Uninstall'];
    try {
      const action = await select('OpenCode Menu', options);
      if (!action) return;
      switch (action) {
        case 'Install OpenCode': await this.installOpenCode(); break;
        case 'Check version': await this.checkVersion(); break;
        case 'Update': await this.updateOpenCode(); break;
        case 'Uninstall': await this.uninstallOpenCode(); break;
      }
    } catch (e) { }
  }

  async installOpenCode(): Promise<void> {
    try {
      const confirmed = await confirm('Install OpenCode?', 'This will download the standalone OpenCode binary (~130 MB). Requires internet connection.');
      if (!confirmed) return;
      await this.showInstaller('install');
    } catch (error) { toast?.('Error: ' + String(error)); }
  }

  async checkVersion(): Promise<void> {
    try {
      const version = await this.installer.getInstalledVersion().catch(() => null);
      if (version) {
        alert('OpenCode', `Installed version: ${version}`);
        return;
      }
      if (getExecutor()) {
        const confirmed = await confirm('OpenCode is not installed', 'Install the standalone OpenCode binary now?');
        if (confirmed) await this.showInstaller('install');
        return;
      }
      const term = await terminal.create({ name: 'Check Version' });
      await terminal.write(term.id, 'export PATH="$HOME/.opencode/bin:$PATH"\r\n');
      await terminal.write(term.id, "opencode --version\r\n");
    } catch (error) { toast?.('Error: ' + String(error)); }
  }

  async updateOpenCode(): Promise<void> {
    try {
      const confirmed = await confirm('Update OpenCode?', 'This will download the latest standalone OpenCode binary (~130 MB).');
      if (!confirmed) return;
      await this.showInstaller('update');
    } catch (error) { toast?.('Error: ' + String(error)); }
  }

  async uninstallOpenCode(): Promise<void> {
    let confirmed: boolean;
    try { confirmed = await confirm('Uninstall OpenCode?', 'This will remove the standalone OpenCode binary from your device.'); }
    catch (e) { return; }
    if (!confirmed) return;
    await this.showInstaller('uninstall');
  }

  private async showInstaller(mode: InstallMode): Promise<void> {
    this.installMode = mode;
    if (this.installing) {
      this.installPage?.present();
      toast?.('OpenCode operation already in progress.');
      return;
    }
    const ui = this.installPage;
    if (mode === 'uninstall') {
      await this.runUninstall();
      return;
    }
    if (!getExecutor()) {
      ui?.open(mode);
      ui?.setPhase('preparing', 'Background executor unavailable — opening terminal fallback…');
      await this.installViaTerminal();
      ui?.hide();
      return;
    }
    await this.runInstaller(mode);
  }

  private async runInstaller(mode: InstallMode): Promise<void> {
    if (this.installing) {
      this.installPage?.present();
      return;
    }
    this.installMode = mode;
    const ui = this.installPage;
    ui?.open(mode);
    ui?.setRunning(true);
    ui?.setPhase('preparing', 'Checking the latest OpenCode release…');
    this.installing = true;
    try {
      const result = await this.installer.install({
        onProgress: (update) => {
          ui?.setPhase(update.phase, update.version ? `Version ${update.version}` : undefined);
          if (update.phase === 'downloading') ui?.setProgress(update.downloaded, update.total);
        },
        onLog: (line) => ui?.appendLog(line),
      });
      if (result.success) {
        ui?.complete(mode === 'update' ? 'OpenCode updated' : 'OpenCode installed', result.version);
        toast?.(result.version ? `OpenCode installed: ${result.version}` : 'OpenCode installed!');
      } else if (result.cancelled) {
        ui?.cancelled();
      } else {
        ui?.fail(result.error || 'Installation failed.');
        toast?.('OpenCode installation failed. See log for details.');
      }
    } finally {
      this.installing = false;
      ui?.setRunning(false);
    }
  }

  private async runUninstall(): Promise<void> {
    if (this.installing) {
      this.installPage?.present();
      return;
    }
    const ui = this.installPage;
    ui?.open('uninstall');
    ui?.setRunning(true);
    ui?.setPhase('uninstalling', 'Removing OpenCode…');
    this.installing = true;
    try {
      if (!getExecutor()) {
        await this.uninstallViaTerminal();
        ui?.hide();
        return;
      }
      const ok = await this.installer.uninstall((line) => ui?.appendLog(line));
      if (ok) {
        ui?.complete('OpenCode uninstalled', undefined, false);
        toast?.('OpenCode uninstalled.');
      } else {
        ui?.fail('Uninstall failed. See log for details.');
      }
    } finally {
      this.installing = false;
      ui?.setRunning(false);
    }
  }

  private async installViaTerminal(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'Install OpenCode' });
      const script = buildInstallScript().replace(/\n/g, '\r\n');
      await terminal.write(
        term.id,
        `cat > /tmp/opencode-acode-install.sh <<'OPENCODE_INSTALL_EOF'\r\n${script}OPENCODE_INSTALL_EOF\r\n`,
      );
      await terminal.write(term.id, 'sh /tmp/opencode-acode-install.sh\r\n');
      toast?.('Installing OpenCode in terminal…');
    } catch (error) {
      toast?.('Error: ' + String(error));
    }
  }

  private async uninstallViaTerminal(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'Uninstall OpenCode' });
      const script = buildUninstallScript().replace(/\n/g, '\r\n');
      await terminal.write(
        term.id,
        `cat > /tmp/opencode-acode-uninstall.sh <<'OPENCODE_UNINSTALL_EOF'\r\n${script}OPENCODE_UNINSTALL_EOF\r\n`,
      );
      await terminal.write(term.id, 'sh /tmp/opencode-acode-uninstall.sh\r\n');
      toast?.('Uninstalling OpenCode in terminal…');
    } catch (error) {
      toast?.('Uninstall failed: ' + String(error));
    }
  }

  async destroy(): Promise<void> {
    if (this.installer.isRunning()) {
      void this.installer.cancel();
    }
    this.installPage?.destroy();
    this.installPage = null;
    if (this.sideBtn) {
      this.sideBtn.hide();
      this.sideBtn = null;
    }

    const commands = this.commandApi;
    if (commands) {
      try {
        this.registeredCommands.forEach(cmd => commands.remove(cmd.name));
      } catch (e) { console.error('OpenCode: command removal failed', e); }
    }
    this.registeredCommands = [];
    this.commandApi = null;
  }
}

const win = window as Window & { acode?: AcodeModule };
if (win.acode) {
  const opencodePlugin = new OpenCodeAlpinePlugin();
  win.acode.setPluginInit(plugin.id, async (_baseUrl: string, $page: unknown, { cacheFileUrl, cacheFile, firstInit }: { cacheFileUrl: string; cacheFile: unknown; firstInit: boolean }) => {
    await opencodePlugin.init(firstInit, $page as PageLike | null);
  });
  win.acode.setPluginUnmount(plugin.id, () => opencodePlugin.destroy());
}

export {};