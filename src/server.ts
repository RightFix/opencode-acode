import { PATH_EXPORT_COMMAND, buildRunCommand } from './runtime';

export const OPENCODE_PORT = 4123;
export const OPENCODE_HOST = '127.0.0.1';
export const OPENCODE_BASE_URL = `http://${OPENCODE_HOST}:${OPENCODE_PORT}`;

interface BackgroundExecutorLike {
  start(command: string, onData: (type: string, data: string) => void, alpine?: boolean): Promise<string>;
  stop(uuid: string): Promise<string>;
  isRunning(uuid: string): Promise<boolean>;
}

interface ExecutorLike {
  execute(command: string, alpine?: boolean): Promise<string>;
  BackgroundExecutor?: BackgroundExecutorLike;
}

function getExecutor(): ExecutorLike | null {
  try {
    const ex = (globalThis as unknown as { Executor?: ExecutorLike }).Executor;
    if (ex && typeof ex.execute === 'function') return ex;
  } catch { /* unavailable */ }
  return null;
}

function getBackgroundExecutor(): BackgroundExecutorLike | null {
  try {
    const ex = getExecutor();
    const bg = ex?.BackgroundExecutor;
    if (bg && typeof bg.start === 'function' && typeof bg.stop === 'function') return bg;
  } catch { /* unavailable */ }
  return null;
}

export function generatePassword(): string {
  try {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    const random = Math.random().toString(16).slice(2) + Date.now().toString(16);
    return random.replace(/[^a-f0-9]/gi, '').slice(0, 32) || 'opencode';
  }
}

function base64UrlEncode(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildAuthTokenUrl(password: string): string {
  return `${OPENCODE_BASE_URL}/?auth_token=${base64UrlEncode(`opencode:${password}`)}`;
}

function quotePath(path: string): string {
  return `'${path.replace(/'/g, `'\\''`)}'`;
}

export function buildServerCommand(password: string, cwd: string | null): string {
  const cd = cwd ? `cd ${quotePath(cwd)}\n` : '';
  // Set both names: current docs use OPENCODE_PASSWORD, older V2 builds use
  // OPENCODE_SERVER_PASSWORD. Values are hex, so they are shell-safe.
  const env = `export OPENCODE_PASSWORD=${password}\nexport OPENCODE_SERVER_PASSWORD=${password}\n`;
  return `${cd}${env}${buildRunCommand('opencode', `serve --port ${OPENCODE_PORT} --hostname ${OPENCODE_HOST}`)}`;
}

export class OpenCodeServer {
  private uuid: string | null = null;
  private password: string | null = null;
  private logLines: string[] = [];
  private starting: Promise<void> | null = null;

  isRunning(): boolean {
    return this.uuid !== null;
  }

  getUrl(): string {
    return buildAuthTokenUrl(this.password ?? generatePassword());
  }

  getLog(): string {
    return this.logLines.join('\n');
  }

  async start(cwd: string | null = null): Promise<void> {
    if (this.uuid) return;
    if (this.starting) return this.starting;
    this.starting = this.doStart(cwd);
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  private async doStart(cwd: string | null): Promise<void> {
    const bg = getBackgroundExecutor();
    if (!bg) throw new Error('Acode background executor is not available.');
    const password = generatePassword();
    this.password = password;
    this.logLines = [];
    const command = buildServerCommand(password, cwd);
    const uuid = await bg.start(command, (type, data) => {
      const line = String(data ?? '').replace(/\r$/, '').trim();
      if (!line) return;
      this.logLines.push(`${type}: ${line}`);
      if (this.logLines.length > 60) this.logLines.shift();
    }, true);
    this.uuid = uuid;
    try {
      await this.waitForReady(password);
    } catch (e) {
      await this.stop();
      throw e;
    }
  }

  private async waitForReady(password: string): Promise<void> {
    const startedAt = Date.now();
    const timeout = 30000;
    while (Date.now() - startedAt < timeout) {
      if (await this.health(password)) return;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const tail = this.getLog().split('\n').slice(-10).join('\n');
    throw new Error(`OpenCode server did not start within 30s.${tail ? `\n${tail}` : ''}`);
  }

  private async health(password: string): Promise<boolean> {
    const executor = getExecutor();
    if (!executor) return false;
    try {
      const auth = `Buffer.from("opencode:${password}").toString("base64")`;
      const script = [
        PATH_EXPORT_COMMAND,
        `node -e 'const h=require("http");const a=${auth};h.get({host:"${OPENCODE_HOST}",port:${OPENCODE_PORT},path:"/global/health",headers:{Authorization:"Basic "+a}},r=>process.exit(r.statusCode<400?0:1)).on("error",()=>process.exit(1))'`,
      ].join('\n');
      await executor.execute(script, true);
      return true;
    } catch {
      return false;
    }
  }

  async stop(): Promise<void> {
    const bg = getBackgroundExecutor();
    const uuid = this.uuid;
    if (bg && uuid) {
      try { await bg.stop(uuid); } catch { /* ignore */ }
    }
    const executor = getExecutor();
    if (executor) {
      try {
        await executor.execute(`pkill -f "opencode serve --port ${OPENCODE_PORT}" || true`, true);
      } catch { /* ignore */ }
    }
    this.uuid = null;
    this.password = null;
  }

  async isAlive(): Promise<boolean> {
    if (!this.uuid) return false;
    const bg = getBackgroundExecutor();
    if (!bg) return true;
    try { return await bg.isRunning(this.uuid); } catch { return false; }
  }
}
