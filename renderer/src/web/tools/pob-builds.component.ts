import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import type { PobEvaluateData } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import type { PobContext } from '../background/models';
import { PobService } from '../background/pob.service';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { PobTradeUpgradeComponent } from './pob-trade-upgrade.component';

@Component({
  selector: 'app-pob-builds',
  imports: [TPipe, IconComponent, FormsModule, SelectComponent, PobTradeUpgradeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pob-builds.component.html',
  styleUrl: './pob-builds.component.scss',
})
export class PobBuildsComponent implements OnInit {
  protected pob = inject(PobService);
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);

  protected readonly subTab = signal<'builds' | 'upgrade'>('builds');

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      const sub = p.get('sub');
      if (sub === 'upgrade' || sub === 'builds') this.subTab.set(sub);
    });
    effect(() => {
      if (this.pob.pendingTradeItem()) {
        this.subTab.set('upgrade');
      }
    });
  }
  protected readonly importName = signal('');
  protected readonly importCode = signal('');
  protected readonly editingId = signal('');
  protected readonly editingName = signal('');
  protected readonly testRaw = signal('');
  protected readonly testResult = signal<PobEvaluateData | null>(null);
  protected readonly testSlot = signal('');

  protected readonly itemSetOptions = computed<SelectOption[]>(() => {
    const sets = this.pob.presets()?.item_sets?.item_sets ?? [];
    return sets.map((s) => ({ value: String(s.id), label: String(s.title || s.name || s.id) }));
  });

  protected readonly treeSetOptions = computed<SelectOption[]>(() => {
    const sets = this.pob.presets()?.tree_sets?.tree_sets ?? [];
    return sets.map((s) => ({ value: String(s.id), label: String(s.title || s.name || s.id) }));
  });

  protected readonly loadoutOptions = computed<SelectOption[]>(() => {
    const raw = this.pob.presets()?.loadouts?.loadouts ?? [];
    const out: SelectOption[] = [];
    for (const entry of raw) {
      if (typeof entry === 'string' && entry) {
        out.push({ value: entry, label: entry });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const val = String(obj['id'] ?? obj['name'] ?? obj['title'] ?? '');
        const label = String(obj['name'] ?? obj['title'] ?? val);
        if (val) out.push({ value: val, label });
      }
    }
    return out;
  });

  protected readonly candidateOptions = computed<SelectOption[]>(() =>
    (this.pob.discovery()?.candidates ?? []).map((c) => ({ value: c.path, label: c.display })),
  );

  protected readonly comparePosOptions = computed<SelectOption[]>(() => [
    { value: 'cursor', label: this.i18n.t('set.ov.comparePos.cursor') },
    { value: 'side', label: this.i18n.t('set.ov.comparePos.side') },
  ]);

  protected readonly buildStats = computed(() => {
    const norm = (this.pob.loadedBuild()?.build?.normalized ?? {}) as Record<string, Record<string, unknown>>;
    const off = norm['offense'] ?? {};
    const def = norm['defense'] ?? {};
    const res = (def['resists'] ?? {}) as Record<string, unknown>;
    const dps = off['primary_dps'] ?? off['full_dps'] ?? off['total_dps'];
    const ehp = def['ehp'];
    const life = def['life'];
    const es = def['energy_shield'];
    const fmtNum = (v: unknown): string => {
      const n = Number(v);
      if (!Number.isFinite(n)) return '—';
      if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
      if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
      return Math.round(n).toLocaleString();
    };
    const fmtRes = (v: unknown): string => {
      const n = Number(v);
      return Number.isFinite(n) ? `${Math.round(n)}%` : '—';
    };
    return {
      dps: fmtNum(dps),
      ehp: fmtNum(ehp),
      life: fmtNum(life),
      es: fmtNum(es),
      res: `${fmtRes(res['fire'])} / ${fmtRes(res['cold'])} / ${fmtRes(res['lightning'])} / ${fmtRes(res['chaos'])}`,
    };
  });

  protected readonly testActiveSlot = computed(() => {
    const data = this.testResult();
    if (!data) return null;
    const chosen = this.testSlot();
    return data.slots.find((s) => s.pob_slot === chosen) ?? data.slots.find((s) => s.is_recommended) ?? data.slots[0] ?? null;
  });

  ngOnInit(): void {
    if (!this.pob.pobConfig().pobPath) {
      void this.pob.discover(true).then(() => {
        if (this.pob.activeProfile() && !this.pob.loadedBuild()) {
          void this.pob.loadActiveProfile();
        }
      });
    } else {
      if (!this.pob.validation()) void this.pob.validatePath();
      if (this.pob.activeProfile() && !this.pob.loadedBuild()) void this.pob.loadActiveProfile();
    }
  }

  protected shortPath(p: string | undefined): string {
    if (!p) return '';
    const parts = p.split(/[\\/]/);
    return parts.length > 3 ? '…\\' + parts.slice(-3).join('\\') : p;
  }

  protected async submitCode(): Promise<void> {
    const code = this.importCode().trim();
    if (!code) return;
    const prof = await this.pob.addProfileFromCode(code, this.importName().trim());
    if (prof) {
      this.importName.set('');
      this.importCode.set('');
    }
  }

  protected startRename(id: string, currentName: string): void {
    this.editingId.set(id);
    this.editingName.set(currentName);
  }

  protected saveRename(id: string): void {
    this.pob.renameProfile(id, this.editingName());
    this.editingId.set('');
  }

  protected setContext(context: PobContext): void {
    void this.pob.updatePreset({ context });
  }

  protected setOverlayPosition(overlayPosition: 'cursor' | 'side'): void {
    this.cfg.patch('pob', { overlayPosition });
  }

  protected async runTest(): Promise<void> {
    const raw = this.testRaw().trim();
    if (!raw) return;
    const res = await this.pob.evaluateText(raw);
    if (res.ok) {
      this.testResult.set(res.data);
      this.testSlot.set(res.data.recommended_slot || res.data.slots[0]?.pob_slot || '');
    } else {
      this.testResult.set(null);
    }
  }

  protected verdictLabel(code: string, fallback: string): string {
    const key = 'compare.verdict.' + code.toUpperCase();
    const tr = this.i18n.t(key);
    return tr !== key ? tr : fallback || code;
  }

  protected onTestItemFromTrade(raw: string): void {
    this.testRaw.set(raw);
    this.subTab.set('builds');
    void this.runTest();
  }
}
