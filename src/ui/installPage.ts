import type { InstallPhase } from '../installer';

export type InstallMode = 'install' | 'update' | 'uninstall';

export interface PageLike {
  body?: HTMLElement;
  show(): unknown;
  hide(): unknown;
  setTitle?: (title: string) => void;
}

export interface ActionStackLike {
  push(action: { id: string; action: () => void }): void;
  remove(id: string): boolean;
}

export interface InstallPageCallbacks {
  onCancel: () => void | Promise<void>;
  onClose: () => void;
  onLaunch: () => void | Promise<void>;
  onRetry: () => void | Promise<void>;
  onBack?: () => void | Promise<void>;
}

const PHASE_LABELS: Record<InstallPhase, string> = {
  preparing: 'Preparing…',
  'installing-deps': 'Downloading OpenCode…',
  'installing-opencode': 'Installing OpenCode with the official installer…',
  verifying: 'Verifying…',
  uninstalling: 'Uninstalling…',
  done: 'Complete',
  error: 'Failed',
  cancelled: 'Cancelled',
};

const PAGE_ID = 'com.rightfix.acodeopencode.installer';

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class InstallPageUI {
  private root: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private detailEl: HTMLElement | null = null;
  private trackEl: HTMLElement | null = null;
  private fillEl: HTMLElement | null = null;
  private statsEl: HTMLElement | null = null;
  private logEl: HTMLElement | null = null;
  private cancelBtn: HTMLButtonElement | null = null;
  private launchBtn: HTMLButtonElement | null = null;
  private retryBtn: HTMLButtonElement | null = null;
  private closeBtn: HTMLButtonElement | null = null;
  private logs: string[] = [];
  private actionPushed = false;
  private running = false;

  constructor(
    private page: PageLike,
    private actionStack: ActionStackLike | null,
    private callbacks: InstallPageCallbacks,
  ) {}

  open(mode: InstallMode): void {
    this.ensureBuilt();
    this.reset(mode);
    try { this.page.setTitle?.(mode === 'uninstall' ? 'Uninstall OpenCode' : mode === 'update' ? 'Update OpenCode' : 'Install OpenCode'); } catch { /* ignore */ }
    this.pushAction();
    try { this.page.show(); } catch { /* page already visible */ }
  }

  present(): void {
    this.ensureBuilt();
    this.pushAction();
    try { this.page.show(); } catch { /* page already visible */ }
  }

  hide(): void {
    this.popAction();
    try { this.page.hide(); } catch { /* ignore */ }
  }

  destroy(): void {
    this.popAction();
    try { this.root?.remove(); } catch { /* ignore */ }
    this.root = null;
  }

  setRunning(running: boolean): void {
    this.running = running;
    if (this.cancelBtn) {
      this.cancelBtn.disabled = !running;
      this.cancelBtn.style.display = running ? '' : 'none';
    }
    if (running) {
      if (this.launchBtn) this.launchBtn.style.display = 'none';
      if (this.retryBtn) this.retryBtn.style.display = 'none';
    }
    if (this.closeBtn) this.closeBtn.style.display = running ? 'none' : '';
  }

  setPhase(phase: InstallPhase, detail?: string): void {
    if (this.statusEl) this.statusEl.textContent = PHASE_LABELS[phase] ?? 'Working…';
    if (this.detailEl) this.detailEl.textContent = detail ?? '';
  }

  setIndeterminate(active: boolean, text?: string): void {
    if (!this.trackEl || !this.statsEl || !this.fillEl) return;
    this.trackEl.classList.toggle('oc-indeterminate', active);
    this.trackEl.classList.remove('oc-done', 'oc-error');
    if (active) {
      this.fillEl.style.width = '';
      this.statsEl.textContent = text || 'Working…';
    } else {
      this.fillEl.style.width = '0%';
      this.statsEl.textContent = text || 'Starting…';
    }
  }

  setProgress(downloaded: number, total: number): void {
    if (!this.fillEl || !this.trackEl || !this.statsEl) return;
    if (total > 0) {
      const percent = Math.max(0, Math.min(100, Math.round((downloaded * 100) / total)));
      this.trackEl.classList.remove('oc-indeterminate');
      this.fillEl.style.width = `${percent}%`;
      this.statsEl.textContent = `${formatMb(downloaded)} / ${formatMb(total)} · ${percent}%`;
    } else {
      this.trackEl.classList.add('oc-indeterminate');
      this.fillEl.style.width = '';
      this.statsEl.textContent = `${formatMb(downloaded)} downloaded`;
    }
  }

  appendLog(line: string): void {
    const text = line.replace(/\s+$/g, '');
    if (!text) return;
    this.logs.push(text);
    if (this.logs.length > 120) this.logs.splice(0, this.logs.length - 120);
    if (this.logEl) {
      this.logEl.textContent = this.logs.join('\n');
      this.logEl.scrollTop = this.logEl.scrollHeight;
    }
  }

  complete(title: string, version?: string, showLaunch = true): void {
    this.setRunning(false);
    this.trackEl?.classList.remove('oc-indeterminate', 'oc-error');
    this.trackEl?.classList.add('oc-done');
    if (this.fillEl) this.fillEl.style.width = '100%';
    if (this.statusEl) this.statusEl.textContent = title;
    if (this.detailEl) this.detailEl.textContent = version ? `Version ${version}` : '';
    if (this.launchBtn) this.launchBtn.style.display = showLaunch ? '' : 'none';
  }

  fail(message: string): void {
    this.setRunning(false);
    this.trackEl?.classList.remove('oc-indeterminate', 'oc-done');
    this.trackEl?.classList.add('oc-error');
    if (this.statusEl) this.statusEl.textContent = 'Installation failed';
    if (this.detailEl) this.detailEl.textContent = message;
    if (this.retryBtn) this.retryBtn.style.display = '';
  }

  cancelled(): void {
    this.setRunning(false);
    if (this.statusEl) this.statusEl.textContent = 'Installation cancelled';
    if (this.detailEl) this.detailEl.textContent = 'No changes were installed.';
    if (this.retryBtn) this.retryBtn.style.display = '';
  }

  private reset(mode: InstallMode): void {
    this.logs = [];
    if (this.logEl) this.logEl.textContent = '';
    if (this.fillEl) this.fillEl.style.width = '0%';
    this.trackEl?.classList.remove('oc-indeterminate', 'oc-done', 'oc-error', 'oc-running');
    if (this.statsEl) this.statsEl.textContent = 'Starting…';
    if (this.detailEl) this.detailEl.textContent = '';
    if (this.statusEl) {
      this.statusEl.textContent = mode === 'uninstall' ? PHASE_LABELS.uninstalling : PHASE_LABELS.preparing;
    }
    this.setRunning(true);
  }

  private pushAction(): void {
    if (!this.actionStack || this.actionPushed) return;
    try {
      this.actionStack.push({
        id: PAGE_ID,
        action: () => {
          if (this.running && this.callbacks.onBack) {
            void this.callbacks.onBack();
            return;
          }
          if (this.running) {
            void this.callbacks.onCancel();
          }
          this.hide();
        },
      });
      this.actionPushed = true;
    } catch { /* action stack unavailable */ }
  }

  private popAction(): void {
    if (!this.actionStack || !this.actionPushed) return;
    try { this.actionStack.remove(PAGE_ID); } catch { /* ignore */ }
    this.actionPushed = false;
  }

  private ensureBuilt(): void {
    const host = this.page.body ?? (this.page as unknown as HTMLElement);
    if (this.root && this.root.isConnected) return;
    if (!host) return;

    const style = document.createElement('style');
    style.textContent = `
      .oc-install{padding:20px 16px 32px;max-width:640px;margin:0 auto;color:var(--text-color,#eee);font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
      .oc-install h2{font-size:20px;margin:0 0 8px}
      .oc-install-status{font-size:18px;font-weight:700;margin:0 0 4px}
      .oc-install-detail{font-size:13px;opacity:.8;margin:0 0 16px;min-height:18px;word-break:break-word}
      .oc-install-track{height:14px;border-radius:999px;background:var(--border-color,#3a3f45);overflow:hidden;position:relative}
      .oc-install-fill{height:100%;width:0%;background:#4caf50;border-radius:999px;transition:width .3s ease}
      .oc-install-track.oc-done .oc-install-fill{background:#2e7d32}
      .oc-install-track.oc-error .oc-install-fill{background:#e53935}
      .oc-install-track.oc-indeterminate .oc-install-fill{width:35%;animation:oc-install-slide 1.2s ease-in-out infinite alternate}
      @keyframes oc-install-slide{from{margin-left:0}to{margin-left:65%}}
      .oc-install-stats{font-size:13px;margin:8px 0 16px;opacity:.85}
      .oc-install-log{height:180px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-family:Consolas,Menlo,monospace;font-size:11px;line-height:1.5;padding:10px 12px;border-radius:8px;background:rgba(127,127,127,.14);border:1px solid var(--border-color,#3a3f45)}
      .oc-install-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}
      .oc-install-actions button{padding:9px 14px;border-radius:8px;border:1px solid var(--border-color,#3a3f45);background:var(--background-color,#22262b);color:var(--text-color,#eee);font-weight:700;cursor:pointer}
      .oc-install-actions button:disabled{opacity:.45;cursor:default}
      .oc-install-actions .oc-primary{background:#2e7d32;border-color:#2e7d32;color:#fff}
      .oc-install-actions .oc-danger{background:#b71c1c;border-color:#b71c1c;color:#fff}
    `;

    const root = document.createElement('div');
    root.className = 'oc-install';
    root.innerHTML = `
      <style></style>
      <h2>OpenCode</h2>
      <p class="oc-install-status" data-role="status">Preparing…</p>
      <p class="oc-install-detail" data-role="detail"></p>
      <div class="oc-install-track" data-role="track" role="progressbar" aria-valuemin="0" aria-valuemax="100">
        <div class="oc-install-fill" data-role="fill"></div>
      </div>
      <p class="oc-install-stats" data-role="stats">Starting…</p>
      <pre class="oc-install-log" data-role="log"></pre>
      <div class="oc-install-actions">
        <button type="button" class="oc-danger" data-role="cancel">Cancel</button>
        <button type="button" class="oc-primary" data-role="launch" style="display:none">Open OpenCode</button>
        <button type="button" data-role="retry" style="display:none">Retry</button>
        <button type="button" data-role="close">Close</button>
      </div>
    `;

    const scopedStyle = root.querySelector('style');
    if (scopedStyle) scopedStyle.textContent = style.textContent;

    this.statusEl = root.querySelector('[data-role="status"]') as HTMLElement | null;
    this.detailEl = root.querySelector('[data-role="detail"]') as HTMLElement | null;
    this.trackEl = root.querySelector('[data-role="track"]') as HTMLElement | null;
    this.fillEl = root.querySelector('[data-role="fill"]') as HTMLElement | null;
    this.statsEl = root.querySelector('[data-role="stats"]') as HTMLElement | null;
    this.logEl = root.querySelector('[data-role="log"]') as HTMLElement | null;
    this.cancelBtn = root.querySelector('[data-role="cancel"]') as HTMLButtonElement | null;
    this.launchBtn = root.querySelector('[data-role="launch"]') as HTMLButtonElement | null;
    this.retryBtn = root.querySelector('[data-role="retry"]') as HTMLButtonElement | null;
    this.closeBtn = root.querySelector('[data-role="close"]') as HTMLButtonElement | null;

    if (this.cancelBtn) this.cancelBtn.onclick = () => void this.callbacks.onCancel();
    if (this.launchBtn) this.launchBtn.onclick = () => void this.callbacks.onLaunch();
    if (this.retryBtn) this.retryBtn.onclick = () => void this.callbacks.onRetry();
    if (this.closeBtn) this.closeBtn.onclick = () => this.callbacks.onClose();

    try { host.innerHTML = ''; } catch { /* ignore */ }
    host.appendChild(root);
    this.root = root;
  }
}
