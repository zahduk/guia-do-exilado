import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PatrimonyItem } from '../../../../ipc/types';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { IconsService } from '../background/icons.service';
import { plainText } from '../background/plain-text';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ninjaImage } from '../ui/ninja-image';
import { numberText } from '../ui/number-text';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { waitText } from '../ui/wait-text';
import { ACCOUNT_RE, CHART_H, type TabRow, UNPRICED, activeKind, chartNote, chips, nearestPoint, sparkPoints, tabRows, valueDelta, valueHistory, visibleItems } from './patrimony-view';
import { PatrimonyService } from './patrimony.service';
import { StashSetupListComponent } from './stash-setup-list.component';

const MAX_ROWS = 400;
const MINUTE_MS = 60_000;
const DIVINE = 'icons/ninja/currency-divine.png';

// Net worth tab: reads the public stash tabs only when the player clicks Update. Browser test: #/patrimonio?demo=1.
@Component({
  selector: 'app-patrimony',
  imports: [TPipe, IconComponent, FormsModule, SelectComponent, StashSetupListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './patrimony.component.html',
  styleUrl: './patrimony.component.scss',
})
export class PatrimonyComponent {
  private i18n = inject(I18n);
  private cfg = inject(ConfigService);
  private game = inject(DataService);
  private icons = inject(IconsService);
  private injector = inject(Injector);

  private svc = inject(PatrimonyService);

  protected readonly state = this.svc.state;
  protected readonly progress = this.svc.progress;
  protected readonly reading = this.svc.reading;
  protected readonly error = this.svc.error;
  protected readonly setup = this.svc.setup;
  protected readonly setupProblem = this.svc.setupProblem;
  protected readonly needsCheck = this.svc.needsCheck;
  protected readonly query = this.svc.query;
  protected readonly showUnpriced = this.svc.showUnpriced;
  protected readonly kind = this.svc.kind;
  private readonly tab = this.svc.tab;
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  protected readonly accountDraft = signal('');
  protected readonly editAccount = signal(false);
  protected readonly accountBad = signal(false);
  protected readonly saving = signal(false);
  private readonly now = signal(Date.now());
  private clock: ReturnType<typeof setTimeout> | undefined;

  // Minutes until Update unlocks (0 = free); the main process enforces it too.
  protected readonly waitMin = computed(() => {
    const left = (this.state()?.readyAt ?? 0) - this.now();
    return left > 0 ? Math.ceil(left / 60_000) : 0;
  });

  private readonly saved = computed(() => this.state()?.saved ?? null);
  protected readonly account = computed(() => this.state()?.account || '');
  protected readonly league = computed(() => this.saved()?.league || this.state()?.league || '');
  private readonly off = computed(() => this.saved()?.off ?? []);
  // Tabs in the total first, then the ones left out.
  protected readonly tabs = computed(() => {
    const all = tabRows(this.saved()?.items ?? [], this.off(), (it) => this.icon(it));
    return [...all.filter((t) => t.on), ...all.filter((t) => !t.on)];
  });
  protected readonly counted = computed(() => this.tabs().filter((t) => t.on));
  protected readonly checked = computed(() => this.counted().length);
  protected readonly countedItems = computed(() => this.counted().reduce((n, t) => n + t.items, 0));
  // The open tab; null = all of them (also when the last reading no longer has it).
  protected readonly open = computed(() => this.tabs().find((t) => t.name === this.tab()) ?? null);
  protected readonly sums = computed(() => chips(this.saved()?.items ?? [], this.off(), (it) => this.icon(it)));
  // The type menu counts what the list below can show: the open tab, or every tab in the total.
  private readonly listSums = computed(() => {
    const t = this.open();
    return t ? chips((this.saved()?.items ?? []).filter((it) => it.tab === t.name), [], (it) => this.icon(it)) : this.sums();
  });
  protected readonly activeKind = computed(() => activeKind(this.kind(), this.listSums()));
  protected readonly onlyUnpriced = computed(() => !this.open() && this.activeKind() === UNPRICED);
  protected readonly kindOptions = computed<SelectOption[]>(() => {
    const { total, unpriced, kinds } = this.listSums();
    const value = (v: number) => ({ note: this.num(v), noteImage: DIVINE });
    return [
      { value: '', label: this.i18n.t('pat.all'), ...value(total) },
      ...kinds.map((c) => ({ value: c.id, label: this.kindLabel(c.id), image: c.icon, ...value(c.value) })),
      ...(unpriced ? [{ value: UNPRICED, label: this.i18n.t('pat.kind.unpriced'), note: this.int(unpriced) }] : []),
    ];
  });
  protected readonly exTotal = computed(() => this.sums().total * (this.saved()?.exPerDiv ?? 0));

  private readonly values = computed(() => valueHistory(this.saved()?.history ?? [], this.off()));

  protected readonly delta = computed(() => valueDelta(this.values(), this.saved()?.at ?? 0));
  protected readonly chartNote = chartNote;

  protected readonly chart = computed(() => {
    const h = this.values();
    const points = sparkPoints(h.map((p) => p.div));
    if (!points) return null;
    const values = h.map((p) => p.div);
    const dots = points.split(' ').map((p) => Number(p.slice(p.indexOf(',') + 1)) / CHART_H);
    return { points, dots, lastY: dots[dots.length - 1] * 100, from: h[0].at, to: h[h.length - 1].at, high: this.num(Math.max(...values)), low: this.num(Math.min(...values)) };
  });

  // The update under the mouse.
  private readonly looking = signal(-1);
  protected readonly point = computed(() => {
    const p = this.values()[this.looking()];
    const c = this.chart();
    if (!p || !c) return null;
    const x = (this.looking() / (this.values().length - 1)) * 100;
    return { x, y: c.dots[this.looking()] * 100, value: this.num(p.div), when: this.when(p.at) };
  });

  protected readonly MAX_ROWS = MAX_ROWS;
  private readonly found = computed(() => {
    const q = plainText(this.query().trim());
    const tab = this.open()?.name ?? '';
    const all = visibleItems(this.saved()?.items ?? [], this.off(), { tab, kind: this.activeKind(), showUnpriced: this.showUnpriced() });
    return all.filter((it) => !q || plainText(this.label(it)).includes(q) || (!tab && plainText(it.tab).includes(q)));
  });
  protected readonly foundN = computed(() => this.found().length);
  protected readonly rows = computed(() => this.found().slice(0, MAX_ROWS));

  protected readonly bar = computed(() => {
    const p = this.progress();
    if (!p || !p.steps) return 4;
    return p.stage === 'search' ? Math.round((p.step / p.steps) * 20) : 20 + Math.round(((p.step - 1) / p.steps) * 80);
  });

  constructor() {
    void this.icons.load();
    // A tab that is gone must not open by itself if a later reading brings it back.
    effect(() => {
      if (this.saved() && this.tab() && !this.open()) this.tab.set('');
    });
    effect(() => {
      const readyAt = this.state()?.readyAt ?? 0;
      this.now.set(Date.now());
      this.scheduleClock(readyAt);
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.clock);
      // An old notice does not greet the next visit; one that comes while away does.
      if (!this.reading()) this.svc.clearError();
    });
    void this.svc.load();
  }

  protected setUp(): void {
    void this.svc.setUp();
  }

  // Wakes exactly when the 'in N min' label changes and when the lock ends, so Update unlocks on time.
  private scheduleClock(readyAt: number): void {
    clearTimeout(this.clock);
    const left = readyAt - Date.now();
    if (left <= 0) return;
    this.clock = setTimeout(() => {
      this.now.set(Date.now());
      this.scheduleClock(readyAt);
    }, left % MINUTE_MS || MINUTE_MS);
  }

  protected update(): void {
    void this.svc.update();
  }

  // Marks the point nearest to the mouse; null = the mouse left the chart.
  protected look(e: MouseEvent | null): void {
    const width = (e?.currentTarget as HTMLElement | null)?.clientWidth;
    this.looking.set(e && width ? nearestPoint(this.values().length, e.offsetX / width) : -1);
  }

  protected openCheck(): void {
    this.svc.openCheck();
  }

  // Short notice when the last reading stopped early on a site error.
  protected readonly partialText = computed(() => {
    const p = this.saved()?.partial;
    if (!p) return '';
    if (p.code === 'wait') return this.i18n.t('pat.partial.wait', { t: waitText(p.retry) });
    return this.i18n.t('pat.partial.' + p.code);
  });

  protected async toggleTab(name: string, eye: HTMLElement): Promise<void> {
    if (!this.saved()) return;
    // The row moves to the other group and drops the focus. Only the keyboard follows it: with the mouse the list would jump.
    const byKeyboard = eye.matches(':focus-visible');
    if (document.activeElement === eye) afterNextRender(() => eye.focus({ preventScroll: !byKeyboard }), { injector: this.injector });
    await this.svc.toggleTab(name);
  }

  protected startEdit(): void {
    this.accountDraft.set(this.account());
    this.accountBad.set(false);
    this.editAccount.set(true);
  }

  protected async saveAccount(): Promise<void> {
    const name = this.accountDraft().trim();
    if (!ACCOUNT_RE.test(name)) {
      this.accountBad.set(true);
      return;
    }
    this.accountBad.set(false);
    this.saving.set(true);
    try {
      // The main process must have the new name before Update can be clicked; its state also hides another account's items.
      if (!(await this.cfg.patch('price', { accountName: name }))) throw new Error('save');
      this.editAccount.set(false);
      await this.svc.load();
    } catch {
      this.svc.fail();
    } finally {
      this.saving.set(false);
    }
  }

  protected pickTab(name: string): void {
    this.tab.set(name);
    this.kind.set('');
    this.toTop();
  }

  private toTop(): void {
    this.list()?.nativeElement.scrollTo({ top: 0 });
  }

  protected countText(n: number): string {
    return n === 1 ? this.i18n.t('pat.tab.one') : this.i18n.t('pat.tab.items', { n });
  }

  protected topTip(t: TabRow): string {
    return t.top ? this.i18n.t('pat.tab.top', { name: this.game.gameName(t.top) }) : '';
  }

  protected pickKind(id: string): void {
    this.kind.set(id);
    this.toTop();
  }

  // The count in the header is of all the tabs together, so an open tab closes.
  protected pickUnpriced(): void {
    const next = this.onlyUnpriced() ? '' : UNPRICED;
    this.pickTab('');
    this.kind.set(next);
  }

  protected label(it: PatrimonyItem): string {
    return this.game.gameName(it.name);
  }

  protected icon(it: PatrimonyItem): string {
    return (!it.unique && this.icons.get(it.name)) || ninjaImage(it.icon);
  }

  protected kindLabel(id: string): string {
    return id === 'unique' ? this.i18n.t('pat.kind.unique') : this.i18n.t('eco.kind.' + id);
  }

  protected progressTitle(): string {
    const p = this.progress();
    if (!p || p.stage === 'prices') return this.i18n.t('pat.prog.prices');
    if (p.stage === 'search') return this.i18n.t('pat.prog.search', { cat: this.i18n.t('pat.cat.' + p.cat) });
    return this.i18n.t('pat.prog.fetch');
  }

  protected progressText(): string {
    const p = this.progress();
    if (!p?.steps || p.stage === 'prices') return '';
    if (p.stage === 'search') return this.i18n.t('pat.prog.searches', { a: p.step, b: p.steps });
    const items = this.i18n.t('pat.prog.items', { a: p.items, b: p.itemsTotal });
    return p.etaS ? `${items} · ${this.i18n.t('pat.prog.eta', { s: p.etaS })}` : items;
  }

  protected num(v: number, digits = 1): string {
    return numberText(v, this.i18n.locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  protected int(v: number): string {
    return numberText(Math.round(v), this.i18n.locale());
  }

  // Under 1 Divine the unit price reads better in Exalted.
  protected unit(it: PatrimonyItem): { value: string; cur: string; icon: string } | null {
    if (it.price == null) return null;
    const ex = this.saved()?.exPerDiv ?? 0;
    if (it.price >= 1 || !ex) return { value: this.num(it.price, it.price >= 10 ? 0 : 1), cur: 'div', icon: 'icons/ninja/currency-divine.png' };
    const v = it.price * ex;
    return { value: this.num(v, v >= 10 ? 0 : 1), cur: 'ex', icon: 'icons/ninja/currency-exalted.png' };
  }

  protected when(at: number): string {
    if (!at) return '';
    const d = new Date(at);
    const today = new Date().toDateString() === d.toDateString();
    const time = d.toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' });
    return today ? this.i18n.t('pat.today', { time }) : `${d.toLocaleDateString(this.i18n.locale(), { day: '2-digit', month: '2-digit' })}, ${time}`;
  }
}
