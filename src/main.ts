import plugin from '../plugin.json';
import { NpmInstaller, getExecutor, selectInstallCommand, PATH_EXPORT_COMMAND, buildVersionCommand, buildDiagnosticsCommand, type InstallMode } from './installer';
import { InstallPageUI, type PageLike, type ActionStackLike } from './ui/installPage';
import { OpenCodePageUI } from './ui/opencodePage';
import { OpenCodeServer } from './server';
import { buildRunCommand } from './runtime';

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
  close?(id: string): Promise<void>;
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
  private installer = new NpmInstaller();
  private server = new OpenCodeServer();
  private installPage: InstallPageUI | null = null;
  private webPage: OpenCodePageUI | null = null;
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
    this.webPage = this.createWebPage();
    this.setupSideButton();
    await this.ensureTerminalEnvironment();

    if (firstInit) void this.autoInstall();
  }

  private async ensureTerminalEnvironment(): Promise<void> {
    try {
      const native = (globalThis as unknown as {
        Terminal?: { isInstalled?: () => Promise<boolean> };
      }).Terminal;
      if (native?.isInstalled && await native.isInstalled()) return;
      const term = await terminal.create({ name: 'OpenCode Environment' });
      if (terminal.close) await terminal.close(term.id);
    } catch (e) {
      console.warn('OpenCode: terminal environment check failed', e);
    }
  }

  private getDirectory(filePath: string): string | null {
    const parts = filePath.split('/');
    parts.pop();
    const newPath = parts.join('/') || '/';
    if (newPath.includes('files/alpine/home')) {
      const paths = newPath.split('files/alpine/home');
      return paths[1] || '';
    }
    const paths = newPath.split('storage/emulated/0');
    return `../sdcard${paths[1] || ''}`;
  }

  private getProjectDir(): string | null {
    const file = editorManager.activeFile as { path?: string; uri?: string; location?: string } | null;
    const filePath = file?.path ?? file?.uri ?? file?.location ?? '';
    if (!filePath) return null;
    return this.getDirectory(filePath);
  }

  private createPage(title: string, fallbackId: string): PageLike | null {
    try {
      const factory = acode.require('page') as ((name: string) => PageLike) | undefined;
      if (typeof factory === 'function') {
        const page = factory(title);
        try { document.body.appendChild(page as unknown as Node); } catch { /* already connected */ }
        return page;
      }
    } catch { /* page unavailable */ }
    try {
      const root = document.createElement('div');
      root.dataset.opencodePage = fallbackId;
      root.style.cssText = 'position:fixed;inset:0;z-index:99998;display:none;background:var(--background-color,#1a1d21);flex-direction:column;';
      document.body.appendChild(root);
      return {
        body: root,
        show: () => { root.style.display = 'flex'; },
        hide: () => { root.style.display = 'none'; },
        setTitle: () => undefined,
      };
    } catch {
      return null;
    }
  }

  private getActionStack(): ActionStackLike | null {
    try {
      const stack = acode.require('actionStack') as ActionStackLike | undefined;
      return stack && typeof stack.push === 'function' ? stack : null;
    } catch {
      return null;
    }
  }

  private setupSideButton(): void {
    const SideButton = acode.require('sideButton') as (options: {
      text: string;
      icon: string;
      onclick: () => void | Promise<void>;
      backgroundColor?: string;
      textColor?: string;
    }) => { show: () => void; hide: () => void };

    try {
      if (typeof acode.addIcon === 'function') {
        acode.addIcon('opencode-icon', 'https://opencode.ai/favicon.svg');
      }
    } catch { /* icon registration is optional */ }

    this.sideBtn = SideButton({
      text: 'OpenCode',
      icon: 'opencode-icon',
      onclick: () => this.openWebUI(),
      backgroundColor: '#4CAF50',
      textColor: '#fff',
    });
    this.sideBtn.show();
  }

  private createInstallPage(): InstallPageUI | null {
    const page = this.providedPage ?? this.createPage('Install OpenCode', 'installer');
    if (!page) return null;
    return new InstallPageUI(page, this.getActionStack(), {
      onCancel: () => this.installer.cancel(),
      onBack: async () => {
        if (!this.installer.isRunning()) {
          this.installPage?.hide();
          return;
        }
        let confirmed = false;
        try {
          confirmed = await confirm('Cancel installation?', 'The operation will stop. No completion is reported unless npm succeeds.');
        } catch { /* cancelled */ }
        if (confirmed) {
          await this.installer.cancel();
          this.installPage?.hide();
        }
      },
      onClose: () => this.installPage?.hide(),
      onLaunch: async () => {
        this.installPage?.hide();
        await this.openWebUI();
      },
      onRetry: () => this.runInstaller(this.installMode),
    });
  }

  private createWebPage(): OpenCodePageUI | null {
    const page = this.createPage('OpenCode', 'web');
    if (!page) return null;
    return new OpenCodePageUI(page, this.getActionStack(), {
      onRestart: () => this.restartServer(),
      onStop: () => this.stopServer(),
      onTerminal: () => this.openTerminal(),
      onBack: () => this.webPage?.hide(),
    });
  }

  private getCommands(): CommandApi | null {
    if (this.commandApi) return this.commandApi;
    try {
      const cmds = acode.require('commands') as CommandsModule | null | undefined;
      if (cmds && typeof cmds.addCommand === 'function' && typeof cmds.removeCommand === 'function') {
        this.commandApi = { add: (cmd) => cmds.addCommand!(cmd), remove: (name) => cmds.removeCommand!(name) };
        return this.commandApi;
      }
      if (cmds?.registry && typeof cmds.registry.add === 'function') {
        this.commandApi = { add: (cmd) => cmds.registry!.add(cmd), remove: (name) => cmds.registry!.remove(name) };
        return this.commandApi;
      }
    } catch { /* legacy fallback */ }
    try {
      if (typeof acode.addCommand === 'function' && typeof acode.removeCommand === 'function') {
        this.commandApi = { add: (cmd) => acode.addCommand!(cmd), remove: (name) => acode.removeCommand!(name) };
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
      { name: 'opencode-open', description: 'OpenCode: Open Web UI', exec: () => this.openWebUI() },
      { name: 'opencode-terminal', description: 'OpenCode: Open Terminal TUI', exec: () => this.openTerminal() },
      { name: 'opencode-install', description: 'OpenCode: Install', exec: () => this.installOpenCode() },
      { name: 'opencode-version', description: 'OpenCode: Check Version', exec: () => this.checkVersion() },
      { name: 'opencode-update', description: 'OpenCode: Update', exec: () => this.updateOpenCode() },
      { name: 'opencode-uninstall', description: 'OpenCode: Uninstall', exec: () => this.uninstallOpenCode() },
      { name: 'opencode-menu', description: 'OpenCode: Show Menu', exec: () => this.showMenu() },
      { name: 'opencode-diagnose', description: 'OpenCode: Diagnose Install', exec: () => this.runDiagnostics() },
    ];
    try {
      this.registeredCommands.forEach((cmd) => commands.add(cmd));
    } catch (e) {
      console.error('OpenCode: command registration failed', e);
    }
  }

  private async autoInstall(): Promise<void> {
    if (this.autoInstalled) return;
    this.autoInstalled = true;
    try {
      if (await this.installer.getInstalledVersion().catch(() => null)) return;
      const confirmed = await confirm('Welcome!', 'OpenCode is not installed. Install it now with npm?');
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
    const options = [
      'Open Web UI', 'Open Terminal TUI', 'Check version', 'Install', 'Update', 'Uninstall', 'Stop server', 'Diagnose install',
    ];
    try {
      const action = await select('OpenCode Menu', options);
      if (!action) return;
      switch (action) {
        case 'Open Web UI': await this.openWebUI(); break;
        case 'Open Terminal TUI': await this.openTerminal(); break;
        case 'Check version': await this.checkVersion(); break;
        case 'Install': await this.installOpenCode(); break;
        case 'Update': await this.updateOpenCode(); break;
        case 'Uninstall': await this.uninstallOpenCode(); break;
        case 'Stop server': await this.stopServer(); break;
        case 'Diagnose install': await this.runDiagnostics(); break;
      }
    } catch { /* cancelled */ }
  }

  async installOpenCode(): Promise<void> {
    try {
      const confirmed = await confirm('Install OpenCode?', 'This installs Node.js/npm if needed, then installs @opencode/cli with npm. Requires internet.');
      if (!confirmed) return;
      await this.showInstaller('install');
    } catch (error) {
      toast?.('Error: ' + String(error));
    }
  }

  async checkVersion(): Promise<void> {
    try {
      const version = await this.installer.getInstalledVersion().catch(() => null);
      if (version) {
        alert('OpenCode', `Installed version: ${version}`);
        return;
      }
      if (getExecutor()) {
        const confirmed = await confirm('OpenCode is not installed', 'Install it now with npm?');
        if (confirmed) await this.showInstaller('install');
        return;
      }
      const term = await terminal.create({ name: 'Check Version' });
      await terminal.write(term.id, 'opencode --version\r\n');
    } catch (error) {
      toast?.('Error: ' + String(error));
    }
  }

  async updateOpenCode(): Promise<void> {
    try {
      const confirmed = await confirm('Update OpenCode?', 'This runs npm install -g @opencode/cli@latest.');
      if (!confirmed) return;
      await this.showInstaller('update');
    } catch (error) {
      toast?.('Error: ' + String(error));
    }
  }

  async uninstallOpenCode(): Promise<void> {
    let confirmed: boolean;
    try {
      confirmed = await confirm('Uninstall OpenCode?', 'This removes OpenCode npm packages and stops the local server.');
    } catch {
      return;
    }
    if (!confirmed) return;
    await this.stopServer();
    await this.showInstaller('uninstall');
  }

  private async showInstaller(mode: InstallMode): Promise<void> {
    this.installMode = mode;
    if (this.installing) {
      this.installPage?.present();
      toast?.('OpenCode operation already in progress.');
      return;
    }
    if (mode === 'uninstall') {
      await this.runUninstall();
      return;
    }
    if (!getExecutor()) {
      this.installPage?.open(mode);
      this.installPage?.setPhase('preparing', 'Background executor unavailable — opening terminal fallback…');
      await this.installViaTerminal();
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
    ui?.setIndeterminate(true, 'Starting…');
    this.installing = true;
    try {
      const result = await this.installer.install({
        onProgress: (update) => {
          ui?.setPhase(update.phase, update.message);
          ui?.setIndeterminate(true, update.message ?? 'Working…');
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
    const ui = this.installPage;
    ui?.open('uninstall');
    ui?.setIndeterminate(true, 'Removing OpenCode…');
    this.installing = true;
    try {
      if (!getExecutor()) {
        await this.uninstallViaTerminal();
        ui?.complete('OpenCode uninstalled', undefined, false);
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
      await terminal.write(term.id, 'apk add --no-cache nodejs npm curl\r\n');
      await terminal.write(
        term.id,
        'npm install -g --loglevel verbose --allow-scripts=@opencode/cli @opencode/cli || npm install -g --loglevel verbose @opencode/cli\r\n',
      );
      await terminal.write(term.id, 'opencode --version\r\n');
      toast?.('Installing OpenCode in terminal…');
    } catch (error) {
      toast?.('Error: ' + String(error));
    }
  }

  private async uninstallViaTerminal(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'Uninstall OpenCode' });
      await terminal.write(term.id, 'npm uninstall -g opencode-ai @opencode/cli\r\n');
      toast?.('Uninstalling OpenCode in terminal…');
    } catch (error) {
      toast?.('Uninstall failed: ' + String(error));
    }
  }

  private async openWebUI(): Promise<void> {
    const version = await this.installer.getInstalledVersion().catch(() => null);
    if (!version) {
      if (getExecutor()) {
        const confirmed = await confirm('OpenCode is not installed', 'Install it now with npm?');
        if (confirmed) await this.showInstaller('install');
      } else {
        alert('OpenCode', 'OpenCode is not installed. Use OpenCode: Install first.');
      }
      return;
    }

    const cwd = this.getProjectDir();
    try {
      if (!this.server.isRunning()) {
        this.webPage?.show();
        this.webPage?.setStatus('Starting OpenCode…');
        this.webPage?.setDetail(cwd ?? 'home directory');
        await this.server.start(cwd);
      }
      this.webPage?.open(this.server.getUrl(), cwd ?? 'home directory');
      this.webPage?.setRunning(true);
      this.webPage?.setStatus('OpenCode');
    } catch (e) {
      this.webPage?.show();
      this.webPage?.setStatus('Failed to start');
      this.webPage?.setDetail(e instanceof Error ? e.message : String(e));
      toast?.('OpenCode server failed to start.');
    }
  }

  private async restartServer(): Promise<void> {
    await this.server.stop();
    await this.openWebUI();
  }

  private async stopServer(): Promise<void> {
    await this.server.stop();
    this.webPage?.setRunning(false);
    this.webPage?.setStatus('Stopped');
    this.webPage?.setDetail('Server stopped. Reopen OpenCode to start again.');
    toast?.('OpenCode server stopped.');
  }

  private async openTerminal(): Promise<void> {
    const version = await this.installer.getInstalledVersion().catch(() => null);
    if (!version) {
      alert('OpenCode', 'OpenCode is not installed. Use OpenCode: Install first.');
      return;
    }
    const term = await terminal.create({ name: 'OpenCode' });
    await terminal.write(term.id, `${PATH_EXPORT_COMMAND}\r\n`);
    const cwd = this.getProjectDir();
    if (cwd) await terminal.write(term.id, `cd "${cwd}"\r\n`);
    await terminal.write(term.id, `${buildRunCommand('opencode', '')}\r\n`);
  }

  async runDiagnostics(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'OpenCode Diagnose' });
      await terminal.write(term.id, `${buildDiagnosticsCommand('opencode')}\r\n`);
      toast?.('OpenCode diagnostics opened');
    } catch (error) {
      alert('Error', String(error));
    }
  }

  async destroy(): Promise<void> {
    if (this.installer.isRunning()) void this.installer.cancel();
    await this.server.stop();
    this.installPage?.destroy();
    this.installPage = null;
    this.webPage?.destroy();
    this.webPage = null;
    if (this.sideBtn) {
      this.sideBtn.hide();
      this.sideBtn = null;
    }
    const commands = this.commandApi;
    if (commands) {
      try {
        this.registeredCommands.forEach((cmd) => commands.remove(cmd.name));
      } catch (e) {
        console.error('OpenCode: command removal failed', e);
      }
    }
    this.registeredCommands = [];
    this.commandApi = null;
  }
}

const win = window as Window & { acode?: AcodeModule };
if (win.acode) {
  const opencodePlugin = new OpenCodeAlpinePlugin();
  win.acode.setPluginInit(
    plugin.id,
    async (_baseUrl: string, $page: unknown, { firstInit }: { cacheFileUrl: string; cacheFile: unknown; firstInit: boolean }) => {
      await opencodePlugin.init(firstInit, $page as PageLike | null);
    },
  );
  win.acode.setPluginUnmount(plugin.id, () => {
    void opencodePlugin.destroy();
  });
}

export { selectInstallCommand };
