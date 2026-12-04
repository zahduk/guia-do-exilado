import { Injectable, computed, signal } from '@angular/core';
import { bridge, type TradeAuthStatus, type TradeCharacterInfo } from './bridge';

@Injectable({ providedIn: 'root' })
export class TradeAuthService {
  readonly status = signal<TradeAuthStatus>({
    hasSession: false,
    authenticated: false,
    expired: false,
    characters: [],
    lastError: '',
    encryptionAvailable: true,
  });
  readonly busy = signal(false);
  readonly error = signal('');
  private loaded = false;

  readonly authenticated = computed(() => this.status().authenticated);
  readonly expired = computed(() => this.status().expired);
  readonly hasSession = computed(() => this.status().hasSession);
  readonly characters = computed<TradeCharacterInfo[]>(() => this.status().characters ?? []);

  async ensureLoaded(): Promise<TradeAuthStatus> {
    if (this.loaded) return this.status();
    return this.refresh();
  }

  async refresh(): Promise<TradeAuthStatus> {
    if (!bridge.isElectron) return this.status();
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await bridge.tradeAuth.status();
      if (r.ok) {
        this.status.set(r.data);
        this.loaded = true;
      } else {
        this.error.set(r.error);
      }
      return this.status();
    } finally {
      this.busy.set(false);
    }
  }

  async openLogin(): Promise<void> {
    await bridge.tradeAuth.openLogin();
  }

  async saveSession(token: string): Promise<boolean> {
    const clean = token.trim();
    if (!clean) return false;
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await bridge.tradeAuth.setSession(clean);
      if (r.ok) {
        this.status.set(r.data);
        this.loaded = true;
        if (r.data.expired && r.data.lastError) {
          this.error.set(r.data.lastError);
          return false;
        }
        return r.data.authenticated;
      }
      this.error.set(r.error);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async clearSession(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await bridge.tradeAuth.clearSession();
      if (r.ok) {
        this.status.set(r.data);
      } else {
        this.error.set(r.error);
      }
    } finally {
      this.busy.set(false);
    }
  }

  markExpired(msg?: string): void {
    this.status.update((s) => ({
      ...s,
      authenticated: false,
      expired: s.hasSession,
      lastError: msg ?? s.lastError,
    }));
  }
}
