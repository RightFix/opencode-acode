import plugin from '../plugin.json';

interface AcodeAlert {
  (title: string, message: string): void;
}
interface AcodePrompt {
  (title: string, message?: string): Promise<string | null>;
}
interface AcodeConfirm {
  (title: string, message?: string): Promise<boolean>;
}
interface AcodeSelect {
  (title: string, options: string[]): Promise<string | null>;
}
interface Terminal { id: string; }
interface TerminalModule {
  create(options: { name: string }): Promise<Terminal>;
  write(id: string, content: string): Promise<void>;
}
interface AcodeCommand {
  name: string;
  description: string;
  requiresView?: boolean;
  exec: (view?: unknown, args?: unknown) => void | Promise<void>;
}
interface CommandApi {
  add: (cmd: AcodeCommand) => void;
  remove: (name: string) => void;
}
interface CommandsModule {
  addCommand?: (cmd: AcodeCommand) => void;
  removeCommand?: (name: string) => void;
  registry?: { add: (cmd: AcodeCommand) => void; remove: (name: string) => void };
}
interface AcodeModule {
  require: (module: string) => unknown;
  addIcon?: (icon: string, url: string) => void;
  addCommand?: (cmd: AcodeCommand) => void;
  removeCommand?: (name: string) => void;
  toast?: (message: string, duration?: number) => void;
  setPluginInit: (id: string, initFn: (baseUrl: string, $page: unknown, ctx: { cacheFileUrl: string; firstInit: boolean }) => Promise<void>) => void;
  setPluginUnmount: (id: string, unmount: () => void) => void;
}
interface SideButtonOptions {
  text: string;
  icon: string;
  onclick: () => void | Promise<void>;
  backgroundColor?: string;
  textColor?: string;
}
interface SideButton { show: () => void; hide: () => void }

let acode!: AcodeModule;
let editorManager!: { isCodeMirror: boolean; activeFile?: { path?: string; uri?: string; location?: string } | null; editor?: { commands: { addCommand: (cmd: AcodeCommand) => void; removeCommand: (name: string) => void } } };
let alert!: AcodeAlert;
let prompt!: AcodePrompt;
let confirm!: AcodeConfirm;
let select!: AcodeSelect;
let terminal!: TerminalModule;
let toast: ((message: string, duration?: number) => void) | undefined;

class OpenCodePlugin {
  private sideBtn: SideButton | null = null;
  private autoInstalled = false;
  private commandApi: CommandApi | null = null;
  private registeredCommands: AcodeCommand[] = [];
  private app: String = '~/.opencode/bin/opencode';

  async init(_baseUrl: string, firstInit = false): Promise<void> {
    const win = window as Window & { acode?: AcodeModule; editorManager?: { isCodeMirror: boolean; editor?: { commands: { addCommand: (cmd: AcodeCommand) => void; removeCommand: (name: string) => void } } } };
    acode = win.acode as AcodeModule;
    editorManager = win.editorManager as { isCodeMirror: boolean; activeFile?: { path?: string; uri?: string; location?: string } | null; editor?: { commands: { addCommand: (cmd: AcodeCommand) => void; removeCommand: (name: string) => void } } };

    // Same order as the Tmux plugin: create the side button before requiring
    // dialogs/terminal, so a missing optional module can never suppress it.
    try { this.setupSideButton(); }
    catch (e) { console.error('Opencode:: side button setup failed', e); }

    try { alert = acode.require('alert') as AcodeAlert; } catch { /* optional */ }
    try { prompt = acode.require('prompt') as AcodePrompt; } catch { /* optional */ }
    try { confirm = acode.require('confirm') as AcodeConfirm; } catch { /* optional */ }
    try { select = acode.require('select') as AcodeSelect; } catch { /* optional */ }
    try { terminal = acode.require('terminal') as TerminalModule; } catch { /* optional */ }
    try { toast = acode.require('toast') as ((message: string, duration?: number) => void) | undefined; } catch { toast = undefined; }

    try { this.registerCommands(); }
    catch (e) { console.error('Opencode:: command registration failed', e); }

    if (firstInit) {
      await this.autoInstall();
    }
  }

  /**
   * Resolve add/remove independently so a build that exposes addCommand but not
   * removeCommand still registers commands into the palette registry.
   */
  private getCommands(): CommandApi {
    if (this.commandApi) return this.commandApi;

    let add: ((cmd: AcodeCommand) => void) | null = null;
    let remove: ((name: string) => void) | null = null;

    try {
      const cmds = acode.require('commands') as CommandsModule | null | undefined;
      if (cmds) {
        if (typeof cmds.addCommand === 'function') add = (cmd) => cmds.addCommand!(cmd);
        else if (cmds.registry && typeof cmds.registry.add === 'function') {
          add = (cmd) => cmds.registry!.add(cmd);
        }
        if (typeof cmds.removeCommand === 'function') remove = (name) => cmds.removeCommand!(name);
        else if (cmds.registry && typeof cmds.registry.remove === 'function') {
          remove = (name) => cmds.registry!.remove(name);
        }
      }
    } catch { /* fall through */ }

    try {
      if (!add && typeof acode.addCommand === 'function') add = (cmd) => acode.addCommand!(cmd);
      if (!remove && typeof acode.removeCommand === 'function') remove = (name) => acode.removeCommand!(name);
    } catch { /* fall through */ }

    const editorCommands = editorManager?.editor?.commands;
    if (editorCommands) {
      if (!add && typeof editorCommands.addCommand === 'function') {
        add = (cmd) => editorCommands.addCommand(cmd);
      }
      if (!remove && typeof editorCommands.removeCommand === 'function') {
        remove = (name) => editorCommands.removeCommand(name);
      }
    }

    this.commandApi = {
      add: add ?? (() => console.warn('Opencode:: no command registration API available')),
      remove: remove ?? (() => {}),
    };
    return this.commandApi;
  }

  registerCommands(): void {
    const commands = this.getCommands();

    // requiresView: false keeps these terminal commands available from the
    // palette even when no file/editor is open.
    this.registeredCommands = [
      { name: 'opencode-install', description: 'OpenCode: Install', requiresView: false, exec: () => this.installopencode() },
      { name: 'opencode-update', description: 'OpenCode: Update', requiresView: false, exec: () => this.updateopencode() },
      { name: 'opencode-uninstall', description: 'OpenCode: Uninstall', requiresView: false, exec: () => this.uninstallopencode() },
      { name: 'opencode-version', description: 'OpenCode: Check Version', requiresView: false, exec: () => this.checkVersion() },
      { name: 'opencode-run', description: 'OpenCode: Run', requiresView: false, exec: () => this.runopencode() },
      { name: 'opencode-menu', description: 'OpenCode: Show Menu', requiresView: false, exec: () => this.showopencodeMenu() },
    ];

    try {
      this.registeredCommands.forEach(cmd => commands.add(cmd));
    } catch (e) { console.error('Opencode:: command registration failed', e); }
  }

  private setupSideButton(): void {
    // Mirrors the Tmux plugin's working implementation.
    const SideButton = acode.require('sideButton') as (options: {
      text: string;
      icon: string;
      onclick: () => void | Promise<void>;
      backgroundColor?: string;
      textColor?: string;
    }) => { show: () => void; hide: () => void };

    this.sideBtn = SideButton({
      text: 'OpenCode',
      icon: 'opencode-icon',
      onclick: () => this.showopencodeMenu(),
      backgroundColor: '#1F1F1F',
      textColor: '#fff',
    });

    this.sideBtn.show();
  }

  async showopencodeMenu() {
    const options = ['Install', 'Open', 'Update', 'Uninstall', 'Check version'];
    try {
      const action = await select('OpenCode Menu', options);
      if (!action) return;
      switch (action) {
        case 'Install': await this.installopencode(); break;
        case 'Open': await this.runopencode(); break;
        case 'Update': await this.updateopencode(); break;
        case 'Uninstall': await this.uninstallopencode(); break;
        case 'Check version': await this.checkVersion(); break;
      }
    } catch (e) { console.error('Opencode:: Menu error:', e); }
  }
    
  /** Auto-install on first plugin download (ask user first). */
  private async autoInstall(): Promise<void> {
    if (this.autoInstalled) return;
    try {
      const confirmed = await confirm('Welcome!', 'OpenCode is not installed. Install it now?');
      if (!confirmed) {
        toast?.('OpenCode install skipped. Use OpenCode: Install anytime.');
        return;
      }
      const term = await terminal.create({ name: 'Install opencode' });
      await terminal.write(term.id, 'apk add curl && curl -fsSL https://opencode.ai/v2/install | bash\r\n');
      await terminal.write(term.id, `${this.app} --version\r\n`);
      await terminal.write(term.id, 'exit \r\n');
      this.autoInstalled = true;
      toast?.('OpenCode installed!');
    } catch (e) {
      toast?.('Auto-install failed. Use OpenCode: Install manually.');
    }
  }

  async installopencode(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'Install opencode' });
      await terminal.write(term.id, 'apk add curl && curl -fsSL https://opencode.ai/v2/install | bash\r\n');
      await terminal.write(term.id, `${this.app} --version\r\n`);
      await terminal.write(term.id, 'exit \r\n');
      toast?.('Installing OpenCode...');
    } catch (error) { toast?.('Error: ' + String(error)); }
  }

  async updateopencode(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'Install opencode' });
      await terminal.write(term.id, `${this.app} update\r\n`);
      await terminal.write(term.id, `${this.app} --version\r\n`);
      await terminal.write(term.id, 'exit \r\n');
      toast?.('Updating OpenCode...');
    } catch (error) { toast?.('Error: ' + String(error)); }
  }

  async uninstallopencode(): Promise<void> {
    let confirmed: boolean;
    try { confirmed = await confirm('Uninstall OpenCode?', 'Are you sure?'); }
    catch (e) { return; }
    if (!confirmed) return;
    try {
      const term = await terminal.create({ name: 'Uninstall opencode' });
      await terminal.write(term.id, ` ${this.app} uninstall \r\n`);
      await terminal.write(term.id, 'exit \r\n');
      toast?.('OpenCode uninstalled.');
    } catch (error) { toast?.('Error: ' + String(error)); }
  }

  async checkVersion(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'Check Version' });
      await terminal.write(term.id, `${this.app} --version\r\n`);
    } catch (error) { toast?.('Error: ' + String(error)); }
  }

  async runopencode(): Promise<void> {
    try {
      const term = await terminal.create({ name: 'Run opencode' });
      const cwd = this.getProjectDir();
      if (cwd) await terminal.write(term.id, `cd "${cwd}"\r\n`);
      await terminal.write(term.id, `${this.app}\r\n`);
    } catch (error) { toast?.('Error: ' + String(error)); }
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

  async destroy(): Promise<void> {
    if (this.sideBtn) {
      this.sideBtn.hide();
      this.sideBtn = null;
    }

    const commands = this.commandApi;
    if (commands) {
      try {
        this.registeredCommands.forEach(cmd => commands.remove(cmd.name));
      } catch (e) { console.error('Opencode:: command removal failed', e); }
    }
    this.registeredCommands = [];
    this.commandApi = null;
  }
}

const win = window as Window & { acode?: AcodeModule };
if (win.acode) {
  const OpenCode = new OpenCodePlugin();
  win.acode.setPluginInit(plugin.id, async (baseUrl, _page, { firstInit }) => {
    await OpenCode.init(baseUrl, firstInit);
  });
  win.acode.setPluginUnmount(plugin.id, () => OpenCode.destroy());
}

export {};
