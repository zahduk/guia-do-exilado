import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import type { AppConfig } from '../background/models';

export type HotkeyName = keyof AppConfig['hotkeys'];

/** Hotkey field: click and press the key; Esc, Backspace or Delete clear it. Validates conflicts before saving into hotkeys.<name>. */
@Component({
  selector: 'app-hotkey-field',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="hk-wrap">
      <input class="hk" [class.err]="!!conflict()" readonly [value]="value() || ('settings.hk.none' | t)" (keydown)="capture($event)" [title]="'settings.hk.hint' | t" />
      @if (conflict()) {
        <span class="hk-err">{{ conflict() }}</span>
      }
    </div>
  `,
  styles: `
    :host {
      display: inline-block;
    }
    .hk-wrap {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
    }
    .hk {
      width: 150px;
      text-align: center;
      cursor: pointer;
      padding: 7px 12px;
      border-radius: 999px;
      border: 1px solid var(--line-2);
      background: #14110e;
      color: var(--text);
      font-size: var(--fs-md);
    }
    .hk:focus {
      outline: none;
      border-color: var(--copper-2);
    }
    .hk.err {
      border-color: var(--danger);
    }
    .hk-err {
      font-size: var(--fs-xs);
      color: var(--danger);
      text-align: right;
    }
  `,
})
export class HotkeyFieldComponent {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  readonly name = input.required<HotkeyName>();
  protected readonly value = computed(() => this.cfg.config().hotkeys[this.name()]);
  protected readonly conflict = signal('');
  private clearTimer: ReturnType<typeof setTimeout> | null = null;

  private showConflict(msg: string): void {
    this.conflict.set(msg);
    if (this.clearTimer) clearTimeout(this.clearTimer);
    this.clearTimer = setTimeout(() => this.conflict.set(''), 4000);
  }

  /** Converts the pressed key into an Electron "accelerator", preventing conflicts with other actions. */
  protected capture(ev: KeyboardEvent): void {
    ev.preventDefault();
    const name = this.name();
    if (ev.key === 'Escape' || ev.key === 'Backspace' || ev.key === 'Delete') {
      this.conflict.set('');
      this.cfg.patch('hotkeys', { [name]: '' } as never);
      return;
    }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(ev.key)) return;

    let next = '';
    if (ev.key === 'CapsLock') {
      next = 'Capslock';
    } else {
      let key = ev.key.length === 1 ? ev.key.toUpperCase() : ev.key;
      if (/^Arrow/.test(key)) key = key.replace('Arrow', '');
      if (key === ' ') key = 'Space';
      const mods = [ev.ctrlKey && 'Ctrl', ev.altKey && 'Alt', ev.shiftKey && 'Shift'].filter(Boolean);
      const isF = /^F\d{1,2}$/.test(key);
      if (!mods.length && !isF && !/^(PageUp|PageDown|Home|End|Insert)$/.test(key)) return; // requires a modifier for common keys
      next = [...mods, key].join('+');
    }

    const norm = next.trim().toLowerCase();
    const other = Object.entries(this.cfg.config().hotkeys).find(
      ([k, v]) => k !== name && String(v || '').trim().toLowerCase() === norm,
    );
    if (other) {
      this.showConflict(this.i18n.t('settings.hk.conflict', { other: this.i18n.t('settings.hk.' + other[0]) }));
      return;
    }
    this.conflict.set('');
    this.cfg.patch('hotkeys', { [name]: next } as never);
  }
}
