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

export const AGENT = 'opencode';
export const INSTALL_COMMAND = 'curl -fsSL https://opencode.ai/install | bash';
export const CHECK_COMMAND = `${AGENT} --version 2>&1 | head -n 1`;
export const DIAGNOSE_COMMAND = [
  `echo "curl: $(command -v curl 2>/dev/null || echo not-found)"`,
  `echo "bash: $(command -v bash 2>/dev/null || echo not-found)"`,
  `echo "opencode: $(command -v opencode 2>/dev/null || echo not-found)"`,
  'echo "HOME: $HOME"',
  'echo "PATH: $PATH"',
  `${AGENT} --version 2>&1 | head -n 3`,
].join('\n');
export const UNINSTALL_COMMAND =
  'BIN="$(command -v opencode 2>/dev/null || true)"; ' +
  'if [ -z "$BIN" ]; then echo "opencode not found on PATH"; exit 1; fi; ' +
  'rm -f "$BIN" && echo "Removed $BIN"';

export function buildRunCommand(args: string): string {
  return args ? `${AGENT} ${args}` : AGENT;
}

const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;

export function getExecutor(): ExecutorLike | null {
  try {
    const ex = (globalThis as unknown as { Executor?: ExecutorLike }).Executor;
    if (ex && typeof ex.start === 'function' && typeof ex.execute === 'function') return ex;
  } catch { /* unavailable */ }
  return null;
}

function cleanLines(output: unknown): string[] {
  return String(output ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export class OpenCodeInstaller {
  private uuid: string | null = null;
  private cancelRequested = false;

  isRunning(): boolean {
    return this.uuid !== null;
  }

  async getInstalledVersion(): Promise<string | null> {
    const executor = getExecutor();
    if (!executor) return null;
    try {
      return cleanLines(await executor.execute(CHECK_COMMAND, true)).pop() || null;
    } catch {
      return null;
    }
  }

  async getDiagnostics(): Promise<string> {
    const executor = getExecutor();
    if (!executor) return 'Executor unavailable';
    try {
      return String(await executor.execute(DIAGNOSE_COMMAND, true) ?? '');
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
      cleanLines(await executor.execute(UNINSTALL_COMMAND, true)).forEach((line) => onLog?.(line));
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
      progress('preparing', 'Checking curl…');
      let curl = '';
      try {
        curl = cleanLines(await executor.execute('command -v curl 2>/dev/null', true)).pop() || '';
      } catch { curl = ''; }
      if (!curl) {
        throw new Error('curl is not available in Acode’s shell. Install curl or use a shell that provides it.');
      }

      let shell = '';
      try {
        shell = cleanLines(await executor.execute('command -v bash 2>/dev/null', true)).pop() || '';
      } catch { shell = ''; }
      if (!shell) {
        throw new Error('bash is required by the official OpenCode installer but is not available in Acode’s shell.');
      }

      progress('installing-opencode', 'Downloading and installing OpenCode…');
      await this.stream(executor, INSTALL_COMMAND, 'installing-opencode', handlers);

      progress('verifying', 'Checking the installed CLI…');
      const version = await this.getInstalledVersion();
      if (!version) {
        const diagnostics = await this.getDiagnostics();
        throw new Error(
          '`opencode --version` could not be verified after installation.\n' +
          'Open a fresh terminal so the installer’s PATH changes take effect.\n' +
          diagnostics,
        );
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
            const tail = recent.slice(-5).join('\n') || 'No output.';
            finish(() => reject(new Error(`Installer failed (exit ${code || 'unknown'}).\n${tail}`)));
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
