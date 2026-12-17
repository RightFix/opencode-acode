import type { ActionStackLike, PageLike } from './installPage';

export interface WebPageCallbacks {
  onRestart: () => void | Promise<void>;
  onStop: () => void | Promise<void>;
  onTerminal: () => void | Promise<void>;
  onBack?: () => void | Promise<void>;
}

const PAGE_ID = 'com.rightfix.acodeopencode.web';

export class OpenCodePageUI {
  private root: HTMLElement | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private statusEl: HTMLElement | null = null;
  private detailEl: HTMLElement | null = null;
  private restartBtn: HTMLButtonElement | null = null;
  private stopBtn: HTMLButtonElement | null = null;
  private actionPushed = false;

  constructor(
    private page: PageLike,
    private actionStack: ActionStackLike | null,
    private callbacks: WebPageCallbacks,
  ) {}

  open(url: string, detail = ''): void {
    this.ensureBuilt();
    if (this.iframe) this.iframe.src = url;
    if (this.statusEl) this.statusEl.textContent = 'OpenCode';
    this.setDetail(detail);
    this.pushAction();
    try { this.page.show(); } catch { /* already shown */ }
  }

  show(): void {
    this.ensureBuilt();
    this.pushAction();
    try { this.page.show(); } catch { /* already shown */ }
  }

  hide(): void {
    this.popAction();
    try { this.page.hide(); } catch { /* ignore */ }
  }

  destroy(): void {
    this.popAction();
    try { this.root?.remove(); } catch { /* ignore */ }
    this.root = null;
    this.iframe = null;
  }

  setStatus(text: string): void {
    if (this.statusEl) this.statusEl.textContent = text;
  }

  setDetail(text: string): void {
    if (this.detailEl) this.detailEl.textContent = text;
  }

  setRunning(running: boolean): void {
    if (this.restartBtn) this.restartBtn.disabled = running;
    if (this.stopBtn) this.stopBtn.disabled = !running;
  }

  private pushAction(): void {
    if (!this.actionStack || this.actionPushed) return;
    try {
      this.actionStack.push({
        id: PAGE_ID,
        action: () => {
          if (this.callbacks.onBack) void this.callbacks.onBack();
          else this.hide();
        },
      });
      this.actionPushed = true;
    } catch { /* unavailable */ }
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
      .oc-web{position:absolute;inset:0;display:flex;flex-direction:column;background:var(--background-color,#1a1d21);color:var(--text-color,#eee);font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;z-index:9999}
      .oc-web-bar{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--border-color,#3a3f45);flex-wrap:wrap}
      .oc-web-title{font-weight:800;font-size:14px;margin-right:6px}
      .oc-web-detail{font-size:11px;opacity:.75;max-width:55vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .oc-web-frame{flex:1;width:100%;border:0;background:#fff}
      .oc-web button{padding:6px 10px;border-radius:6px;border:1px solid var(--border-color,#3a3f45);background:var(--background-color,#22262b);color:var(--text-color,#eee);font-size:12px;font-weight:700;cursor:pointer}
      .oc-web button:disabled{opacity:.45;cursor:default}
    `;

    const root = document.createElement('div');
    root.className = 'oc-web';
    root.innerHTML = `
      <style></style>
      <div class="oc-web-bar">
        <span class="oc-web-title" data-role="status">OpenCode</span>
        <span class="oc-web-detail" data-role="detail"></span>
        <button type="button" data-role="restart">Restart</button>
        <button type="button" data-role="stop">Stop</button>
        <button type="button" data-role="terminal">Terminal TUI</button>
      </div>
      <iframe class="oc-web-frame" data-role="frame" title="OpenCode Web UI"></iframe>
    `;
    const scoped = root.querySelector('style');
    if (scoped) scoped.textContent = style.textContent;

    this.statusEl = root.querySelector('[data-role="status"]') as HTMLElement | null;
    this.detailEl = root.querySelector('[data-role="detail"]') as HTMLElement | null;
    this.iframe = root.querySelector('[data-role="frame"]') as HTMLIFrameElement | null;
    this.restartBtn = root.querySelector('[data-role="restart"]') as HTMLButtonElement | null;
    this.stopBtn = root.querySelector('[data-role="stop"]') as HTMLButtonElement | null;
    const terminalBtn = root.querySelector('[data-role="terminal"]') as HTMLButtonElement | null;

    if (this.restartBtn) this.restartBtn.onclick = () => void this.callbacks.onRestart();
    if (this.stopBtn) this.stopBtn.onclick = () => void this.callbacks.onStop();
    if (terminalBtn) terminalBtn.onclick = () => void this.callbacks.onTerminal();

    try { host.innerHTML = ''; } catch { /* ignore */ }
    host.appendChild(root);
    this.root = root;
  }
}
