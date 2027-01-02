import { Injectable, signal } from '@angular/core';
import { bridge, type UpdateStatus } from './bridge';
import { GITHUB_URL } from './channel.service';

const SEEN_KEY = 'gde.seenVersion';
export const releaseUrl = (version: string): string => `${GITHUB_URL}/releases/tag/v${version}`;

@Injectable({ providedIn: 'root' })
export class UpdateService {
  readonly status = signal<UpdateStatus | null>(null);
  // The version this app was just updated to, until the player opens or closes the note ('' = nothing new).
  readonly justUpdated = signal('');
  private started = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    bridge.update.onStatus((s) => this.status.set(s));
    void bridge.update.get().then((s) => {
      if (!s) return;
      this.status.set(s);
      this.noteVersion(s);
    });
  }

  private noteVersion({ kind, current }: UpdateStatus): void {
    if (kind === 'dev') return;
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen === null) localStorage.setItem(SEEN_KEY, current);
    else if (seen !== current) this.justUpdated.set(current);
  }

  noteSeen(): void {
    localStorage.setItem(SEEN_KEY, this.justUpdated());
    this.justUpdated.set('');
  }

  openNotes(version: string): void {
    void bridge.files.openExternal(releaseUrl(version));
    if (this.justUpdated()) this.noteSeen();
  }

  async check(): Promise<void> {
    this.status.set(await bridge.update.check());
  }

  install(): void {
    void bridge.update.install();
  }
}
