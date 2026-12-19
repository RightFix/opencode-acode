import { PATH_EXPORT_COMMAND, RUNTIME_CHECK_COMMAND, buildDiagnosticsCommand, buildVersionCommand } from './runtime';

export { PATH_EXPORT_COMMAND, RUNTIME_CHECK_COMMAND, buildDiagnosticsCommand, buildVersionCommand } from './runtime';

export type InstallMode = 'install' | 'update' | 'uninstall';

export type InstallPhase =
  | 'preparing'
  | 'installing-deps'
  | 'installing-opencode'
  | 'verifying'
  | 'uninstalling'
  | 'done'
  | 'error'
  | 'cancelled';

export interface InstallProgressUpdate {
  phase: InstallPhase;
  downloaded: number;
  total: number;
  percent: number | null;
  version?: string;
  message?: string;
}

export interface InstallResult {
  success: boolean;
  cancelled?: boolean;
  version?: string;
  error?: string;
}

export interface InstallHandlers {
  onProgress: (update: InstallProgressUpdate) => void;
  onLog: (line: string) => void;
}

interface ExecutorLike {
  start(command: string, onData: (type: string, data: string) => void, alpine?: boolean): Promise<string>;
  write(uuid: string, input: string): Promise<string>;
  stop(uuid: string): Promise<string>;
  execute(command: string, alpine?: boolean): Promise<string>;
  isRunning?: (uuid: string) => Promise<boolean>;
}

class CancelledError extends Error {}

const NPM_ALLOW_SCRIPTS_MIN_VERSION = '11.16.0';
export const INSTALL_DEPS_COMMAND = 'apk add --no-cache nodejs npm';
const CHECK_COMMAND = buildVersionCommand('opencode');
const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;

export function getExecutor(): ExecutorLike | null {
  try {
    const ex = (globalThis as unknown as { Executor?: ExecutorLike }).Executor;
    if (ex && typeof ex.start === 'function' && typeof ex.execute === 'function') return ex;
  } catch { /* unavailable */ }
  return null;
}

export function compareVersions(a: string, b: string): number {
  const pa = String(a).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export function selectInstallCommand(npmVersion: string | null): string {
  const supportsAllowScripts = !!npmVersion && compareVersions(npmVersion, NPM_ALLOW_SCRIPTS_MIN_VERSION) >= 0;
  return supportsAllowScripts
    ? 'npm install -g --loglevel verbose --allow-scripts=@opencode/cli @opencode/cli'
    : 'npm install -g --loglevel verbose @opencode/cli';
}

function cleanLines(output: unknown): string[] {
  return String(output ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function lastLine(output: unknown, fallback: string): string {
  return cleanLines(output).pop() || fallback;
}

export class NpmInstaller {
  private uuid: string | null = null;
  private cancelRequested = false;

  isRunning(): boolean {
    return this.uuid !== null;
  }

  async getInstalledVersion(): Promise<string | null> {
    const executor = getExecutor();
    if (!executor) return null;
    try {
      const out = await executor.execute(CHECK_COMMAND, true);
      return cleanLines(out).pop() || null;
    } catch {
      return null;
    }
  }

  async getDiagnostics(): Promise<string> {
    const executor = getExecutor();
    if (!executor) return 'Executor unavailable';
    try {
      return String(await executor.execute(buildDiagnosticsCommand('opencode'), true) ?? '');
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  async cancel(): Promise<void> {
    this.cancelRequested = true;
    const uuid = this.uuid;
    if (!uuid) return;
    const executor = getExecutor();
    if (!executor) return;
    try { await executor.stop(uuid); } catch { /* already gone */ }
  }

  async uninstall(onLog?: (line: string) => void): Promise<boolean> {
    const executor = getExecutor();
    if (!executor) return false;
    try {
      const out = await executor.execute('npm uninstall -g opencode-ai @opencode/cli', true);
      cleanLines(out).forEach((line) => onLog?.(line));
      return true;
    } catch (e) {
      onLog?.(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async install(handlers: InstallHandlers): Promise<InstallResult> {
    const executor = getExecutor();
    if (!executor) {
      return { success: false, error: 'Background executor is not available on this Acode build.' };
    }
    if (this.uuid) {
      return { success: false, error: 'An OpenCode install is already running.' };
    }
    this.cancelRequested = false;

    const progress = (phase: InstallPhase, message?: string, version?: string) => {
      handlers.onProgress({ phase, downloaded: 0, total: 0, percent: null, message, version });
    };

    try {
      progress('preparing', 'Checking Node.js and npm…');
      let npmVersion = '';
      try {
        npmVersion = lastLine(await executor.execute(RUNTIME_CHECK_COMMAND, true), '');
      } catch {
        npmVersion = '';
      }
      if (!npmVersion) {
        await this.stream(executor, INSTALL_DEPS_COMMAND, 'installing-deps', handlers);
        progress('preparing', 'Re-checking Node.js and npm…');
        try {
          npmVersion = lastLine(await executor.execute(RUNTIME_CHECK_COMMAND, true), '');
        } catch {
          npmVersion = '';
        }
        if (!npmVersion) {
          const diagnostics = await this.getDiagnostics();
          throw new Error(`Node.js and npm could not be verified after installing dependencies.\n${diagnostics}`);
        }
      }

      const command = selectInstallCommand(npmVersion);
      await this.stream(executor, command, 'installing-opencode', handlers);

      progress('verifying', 'Checking the installed CLI…');
      const version = await this.getInstalledVersion();
      if (!version) {
        const diagnostics = await this.getDiagnostics();
        throw new Error(`OpenCode installed but \`opencode --version\` could not be verified.\n${diagnostics}`);
      }
      return { success: true, version };
    } catch (e) {
      if (e instanceof CancelledError || this.cancelRequested) {
        return { success: false, cancelled: true, error: 'Installation cancelled.' };
      }
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private stream(
    executor: ExecutorLike,
    command: string,
    phase: InstallPhase,
    handlers: InstallHandlers,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let buffer = '';
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const recent: string[] = [];

      handlers.onProgress({ phase, downloaded: 0, total: 0, percent: null });

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.uuid = null;
        fn();
      };

      const handleLine = (raw: string) => {
        const line = raw.replace(/\r$/, '').trim();
        if (!line) return;
        recent.push(line);
        if (recent.length > 40) recent.shift();
        handlers.onLog(line);
      };

      const onData = (type: string, data: string) => {
        if (type === 'exit') {
          const code = String(data ?? '').trim();
          if (this.cancelRequested) {
            finish(() => reject(new CancelledError('Installation cancelled.')));
          } else if (code === '0') {
            finish(resolve);
          } else {
            finish(() => reject(new Error(recent[recent.length - 1] || `Command failed (${code || 'unknown'}): ${command}`)));
          }
          return;
        }
        buffer += String(data ?? '');
        let idx: number;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          handleLine(line);
        }
      };

      void (async () => {
        try {
          const uuid = await executor.start(command, onData, true);
          this.uuid = uuid;
          if (this.cancelRequested) {
            try { await executor.stop(uuid); } catch { /* ignore */ }
            finish(() => reject(new CancelledError('Installation cancelled.')));
            return;
          }
          timer = setTimeout(() => {
            const id = this.uuid;
            if (id) void executor.stop(id).catch(() => undefined);
            finish(() => reject(new Error('Installer timed out. Check your connection and try again.')));
          }, INSTALL_TIMEOUT_MS);
        } catch (e) {
          finish(() => reject(e instanceof Error ? e : new Error(String(e))));
        }
      })();
    });
  }
}
