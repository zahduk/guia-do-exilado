import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import { MACRO_ICONS, isMacroCommand, macroIcon } from './macro-icons';
import type { ChatMacro } from '../background/models';
import { HotkeyFieldComponent } from '../ui/hotkey-field.component';
import { IconComponent } from '../ui/icon.component';

const MAX = 9;
const REMOVE_CONFIRM_MS = 4000;
const READY = [
  { command: '/invite {last}', label: 'treq.macro.invite' },
  { command: '/tradewith {last}', label: 'treq.macro.trade' },
  { command: '/hideout {last}', label: 'treq.macro.hideout' },
] as const;

@Component({
  selector: 'app-macros',
  imports: [TPipe, IconComponent, FormsModule, HotkeyFieldComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './macros.component.html',
  styleUrls: ['./macros.component.scss', '../ui/overlay-menu.scss'],
})
export class MacrosComponent {
  readonly embedded = input(false);
  protected cfg = inject(ConfigService);
  private i18n = inject(I18n);

  protected readonly items = computed(() => this.cfg.config().macros.items);
  protected readonly max = MAX;
  protected readonly icons = MACRO_ICONS;
  protected readonly key = computed(() => this.cfg.config().hotkeys.macroMenu || '');

  protected readonly editing = signal<string | null>(null);
  protected readonly draft = signal<ChatMacro>({ id: '', label: '', command: '/', desc: '' });
  protected readonly canSave = computed(() => !!this.draft().label.trim() && isMacroCommand(this.draft().command));
  // First click on Remove asks; a second click within a few seconds deletes.
  protected readonly sureId = signal<string | null>(null);
  private sureTimer = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.sureTimer));
  }

  protected icon(m: Pick<ChatMacro, 'command' | 'icon'>): string {
    return macroIcon(m);
  }

  protected desc(m: ChatMacro): string {
    if (m.desc) return m.desc;
    const key = 'macros.d.' + m.command.trim().toLowerCase();
    const t = this.i18n.t(key);
    return t === key ? '' : t;
  }

  private save(items: ChatMacro[]): void {
    this.cfg.update((c) => ({ ...c, macros: { ...c.macros, items } }));
  }

  protected startNew(): void {
    if (this.items().length >= MAX) return;
    this.draft.set({ id: crypto.randomUUID(), label: '', command: '/', desc: '' });
    this.editing.set('new');
  }

  protected startEdit(m: ChatMacro): void {
    this.draft.set({ ...m, desc: m.desc ?? this.desc(m) });
    this.editing.set(m.id);
  }

  protected patch(field: 'label' | 'command' | 'desc' | 'icon', value: string): void {
    this.draft.update((d) => ({ ...d, [field]: value.slice(0, 256) }));
  }

  protected commit(): void {
    const d = this.draft();
    if (!this.canSave()) return;
    const desc = d.desc?.trim() || undefined;
    const base: ChatMacro = { ...d, label: d.label.trim(), command: d.command.trim(), desc: undefined };
    // The built-in text is not saved, so it keeps following the interface language.
    const clean: ChatMacro = { ...base, desc: desc && desc !== this.desc(base) ? desc : undefined };
    const list = this.items();
    this.save(this.editing() === 'new' ? [...list, clean] : list.map((m) => (m.id === clean.id ? clean : m)));
    this.editing.set(null);
  }

  // Ready items for the player who whispered last; main swaps {last} for the name (nothing is sent before a whisper).
  protected readonly ready = READY;

  protected hasReady(command: string): boolean {
    return this.items().some((m) => m.command === command);
  }

  protected addReady(r: (typeof READY)[number]): void {
    if (this.items().length >= MAX || this.hasReady(r.command)) return;
    this.save([...this.items(), { id: crypto.randomUUID(), label: this.i18n.t(r.label), command: r.command }]);
  }

  protected remove(id: string): void {
    clearTimeout(this.sureTimer);
    if (this.sureId() !== id) {
      this.sureId.set(id);
      this.sureTimer = window.setTimeout(() => this.sureId.set(null), REMOVE_CONFIRM_MS);
      return;
    }
    this.sureId.set(null);
    this.save(this.items().filter((m) => m.id !== id));
    this.editing.set(null);
  }

  protected move(i: number, dir: -1 | 1): void {
    const items = [...this.items()];
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    this.save(items);
  }
}
