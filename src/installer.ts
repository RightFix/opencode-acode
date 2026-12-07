import installerScript from './installer.sh';

export type InstallPhase =
  | 'preparing'
  | 'downloading'
  | 'extracting'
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

export type InstallerEvent =
  | { kind: 'phase'; phase: InstallPhase }
  | { kind: 'progress'; downloaded: number; total: number }
  | { kind: 'version'; version: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string }
  | { kind: 'log'; line: string };

interface ExecutorLike {
  start(command: string, onData: (type: string, data: string) => void, alpine?: boolean): Promise<string>;
  write(uuid: string, input: string): Promise<string>;
  stop(uuid: string): Promise<string>;
  execute(command: string, alpine?: boolean): Promise<string>;
  isRunning?: (uuid: string) => Promise<boolean>;
}

export function getExecutor(): ExecutorLike | null {
  try {
    const ex = (globalThis as unknown as { Executor?: ExecutorLike }).Executor;
    if (ex && typeof ex.start === 'function' && typeof ex.execute === 'function') return ex;
  } catch { /* unavailable */ }
  return null;
}

export function buildInstallScript(): string {
  return installerScript.endsWith('\n') ? installerScript : `${installerScript}\n`;
}

export function buildUninstallScript(): string {
  return [
    'BIN_DIR=${HOME:-/root}/.opencode/bin',
    'rm -f "$BIN_DIR/opencode" "$BIN_DIR/opencode2"',
    'rm -f "$BIN_DIR"/.opencode.new.* 2>/dev/null || true',
    'if command -v npm >/dev/null 2>&1; then',
    '  for PKG in @opencode/cli @opencode-ai/cli; do',
    '    if npm list -g "$PKG" >/dev/null 2>&1; then npm uninstall -g "$PKG" >/dev/null 2>&1 || true; fi',
    '  done',
    'fi',
    'echo "OpenCode uninstalled"',
    '',
  ].join('\n');
}

function stripAnsi(text: string): string {
  return text.replace(/\[[0-9;]*m/g, '');
}

function toNonNegativeInt(value: string | undefined): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function parseInstallerLine(raw: string): InstallerEvent {
  const line = stripAnsi(raw).trim();
  if (!line) return { kind: 'log', line: '' };
  if (line.startsWith('OC_PHASE ')) {
    const phase = line.slice('OC_PHASE '.length).trim();
    const mapped: InstallPhase =
      phase === 'downloading' ? 'downloading' :
      phase === 'extracting' ? 'extracting' :
      phase === 'verifying' ? 'verifying' :
      phase === 'uninstalling' ? 'uninstalling' : 'preparing';
    return { kind: 'phase', phase: mapped };
  }
  if (line.startsWith('OC_PROGRESS ')) {
    const parts = line.slice('OC_PROGRESS '.length).trim().split(/\s+/);
    return {
      kind: 'progress',
      downloaded: toNonNegativeInt(parts[0]),
      total: toNonNegativeInt(parts[1]),
    };
  }
  if (line.startsWith('OC_VERSION ')) {
    return { kind: 'version', version: line.slice('OC_VERSION '.length).trim() };
  }
  if (line === 'OC_DONE') return { kind: 'done' };
  if (line.startsWith('OC_ERROR')) {
    return { kind: 'error', message: line.slice('OC_ERROR'.length).trim() || 'Installation failed' };
  }
  return { kind: 'log', line };
}

export class BinaryInstaller {
  private uuid: string | null = null;
  private cancelRequested = false;
  private finished = false;

  isRunning(): boolean {
    return this.uuid !== null;
  }

  async getInstalledVersion(): Promise<string | null> {
    const executor = getExecutor();
    if (!executor) return null;
    try {
      const out = await executor.execute(
        'BIN="$HOME/.opencode/bin/opencode"; if [ -x "$BIN" ]; then "$BIN" --version 2>/dev/null; elif command -v opencode >/dev/null 2>&1; then opencode --version 2>/dev/null; fi | head -n 1',
        true,
      );
      const text = String(out ?? '').trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
      return text || null;
    } catch {
      return null;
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
      const out = await executor.execute(buildUninstallScript(), true);
      String(out ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l) => onLog?.(l));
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
    this.finished = false;
    let buffer = '';
    let phase: InstallPhase = 'preparing';
    let downloaded = 0;
    let total = 0;
    let version: string | undefined;
    let doneReceived = false;
    let lastError = '';
    const recentLogs: string[] = [];

    return new Promise<InstallResult>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (result: InstallResult) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.finished = true;
        this.uuid = null;
        resolve(result);
      };

      const emitProgress = () => {
        const percent = total > 0 ? Math.max(0, Math.min(100, Math.round((downloaded * 100) / total))) : null;
        handlers.onProgress({ phase, downloaded, total, percent, version, message: lastError || undefined });
      };

      const handleLine = (raw: string) => {
        const event = parseInstallerLine(raw);
        switch (event.kind) {
          case 'phase':
            phase = event.phase;
            emitProgress();
            break;
          case 'progress':
            phase = 'downloading';
            downloaded = event.downloaded;
            total = event.total;
            emitProgress();
            break;
          case 'version':
            version = event.version;
            break;
          case 'done':
            doneReceived = true;
            break;
          case 'error':
            lastError = event.message;
            handlers.onLog(event.message);
            break;
          case 'log':
            if (event.line) {
              recentLogs.push(event.line);
              if (recentLogs.length > 40) recentLogs.shift();
              handlers.onLog(event.line);
            }
            break;
        }
      };

      const onData = (type: string, data: string) => {
        if (type === 'exit') {
          const code = String(data ?? '').trim();
          if (this.cancelRequested) {
            finish({ success: false, cancelled: true, error: 'Installation cancelled.' });
          } else if (code === '0' && doneReceived) {
            finish({ success: true, version });
          } else {
            const fallback = recentLogs[recentLogs.length - 1];
            finish({ success: false, error: lastError || fallback || `Installer exited (${code || 'unknown'}).` });
          }
          return;
        }
        buffer += String(data ?? '');
        let idx: number;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).replace(/\r$/, '');
          buffer = buffer.slice(idx + 1);
          if (line.trim()) handleLine(line);
        }
        if (type === 'stderr' && buffer.trim()) {
          // Progress streams sometimes arrive without trailing newlines; flush on stderr.
          const pending = buffer;
          buffer = '';
          handleLine(pending);
        }
      };

      void (async () => {
        try {
          handlers.onProgress({ phase, downloaded, total, percent: null });
          const uuid = await executor.start('sh -s', onData, true);
          this.uuid = uuid;
          if (this.cancelRequested) {
            try { await executor.stop(uuid); } catch { /* ignore */ }
            finish({ success: false, cancelled: true, error: 'Installation cancelled.' });
            return;
          }
          await executor.write(uuid, buildInstallScript());
          timer = setTimeout(() => {
            if (!settled) {
              const id = this.uuid;
              if (id) void executor.stop(id).catch(() => undefined);
              finish({ success: false, error: 'Installer timed out. Try again or use the terminal fallback.' });
            }
          }, 10 * 60 * 1000);
        } catch (e) {
          finish({ success: false, error: e instanceof Error ? e.message : String(e) });
        }
      })();
    });
  }
}
