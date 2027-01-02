import { ChangeDetectionStrategy, Component, ElementRef, Injector, WritableSignal, afterNextRender, inject, linkedSignal, resource, signal } from '@angular/core';
import { DataService } from '../../background/data.service';
import type { FollowSiteBuild } from '../../background/bridge';
import type { PobBuildProfile } from '../../background/models';
import { PobService } from '../../background/pob.service';
import { I18n, TPipe } from '../../i18n/i18n';
import { BusyDirective } from '../../ui/busy.directive';
import { IconComponent } from '../../ui/icon.component';
import { FollowImportStore } from './follow-import.store';
import { FollowService } from './follow.service';

// Builds kept by the app: follow or delete one, rename the PoB ones, or open another PoB file.
@Component({
  selector: 'app-saved-builds',
  imports: [BusyDirective, TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h3>{{ 'follow.saved' | t }}</h3>
      <button type="button" class="btn small" [disabled]="busy()" [appBusy]="busy()" (click)="openFile()"><app-icon name="folder" [size]="14" /> {{ 'follow.saved.file' | t }}</button>
    </header>
    @if (failed()) {
      <p class="err" role="alert">{{ 'follow.saved.failed' | t }}</p>
    }
    @if (pob.profiles().length || sites().length) {
      <ul>
        @for (p of pob.profiles(); track p.id) {
          <li [class.on]="pob.followedProfile()?.id === p.id">
            @if (editing() === p.id) {
              <input #name [value]="p.name" maxlength="50" [attr.aria-label]="'follow.saved.rename' | t" (keydown.enter)="rename(p.id, name.value)" (keydown.escape)="$event.preventDefault(); stopEditing(p.id)" />
              <button type="button" class="icon-btn" [attr.aria-label]="'character.save' | t" (click)="rename(p.id, name.value)"><app-icon name="check" [size]="14" /></button>
            } @else {
              <button type="button" class="main" [disabled]="busy() || pob.followedProfile()?.id === p.id" [appBusy]="busy()" (click)="use(p.id)">
                <b>{{ p.name }}</b>
                <small>{{ info(p) }}</small>
              </button>
              @if (pob.followedProfile()?.id === p.id) {
                <span class="tag">{{ 'follow.saved.on' | t }}</span>
              }
              <button type="button" class="icon-btn" [attr.data-rename]="p.id" [title]="'follow.saved.rename' | t" [attr.aria-label]="'follow.saved.rename' | t" (click)="open(editing, p.id)"><app-icon name="edit" [size]="14" /></button>
              @if (asking() === p.id) {
                <button type="button" class="btn small danger" (click)="$event.detail < 2 && remove(p.id)" (blur)="asking.set('')">{{ 'follow.saved.deleteSure' | t }}</button>
              } @else {
                <button type="button" class="icon-btn" [title]="'follow.saved.delete' | t" [attr.aria-label]="'follow.saved.delete' | t" (click)="open(asking, p.id)"><app-icon name="trash" [size]="14" /></button>
              }
            }
          </li>
        }
        @for (b of sites(); track b.id) {
          <li [class.on]="follow.build()?.id === b.id">
            <button type="button" class="main" [disabled]="busy() || follow.build()?.id === b.id" [appBusy]="busy()" (click)="useSite(b.id)">
              <b>{{ b.name || ('follow.head.noName' | t) }}</b>
              <small>{{ siteInfo(b) }}</small>
            </button>
            @if (follow.build()?.id === b.id) {
              <span class="tag">{{ 'follow.saved.on' | t }}</span>
            }
            @if (asking() === b.id) {
              <button type="button" class="btn small danger" (click)="$event.detail < 2 && removeSite(b.id)" (blur)="asking.set('')">{{ 'follow.saved.deleteSure' | t }}</button>
            } @else {
              <button type="button" class="icon-btn" [title]="'follow.saved.delete' | t" [attr.aria-label]="'follow.saved.delete' | t" (click)="open(asking, b.id)"><app-icon name="trash" [size]="14" /></button>
            }
          </li>
        }
      </ul>
    } @else {
      <p class="none">{{ 'follow.saved.none' | t }}</p>
    }
  `,
  styleUrl: './saved-builds.component.scss',
})
export class SavedBuildsComponent {
  protected readonly pob = inject(PobService);
  protected readonly follow = inject(FollowService);
  private readonly page = inject(FollowImportStore);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly editing = signal('');
  protected readonly asking = signal('');
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  // Read again when the followed build changes: an import adds one to the list.
  private readonly siteData = resource({ params: () => ({ id: this.follow.build()?.id ?? '' }), loader: () => this.follow.siteBuilds().catch(() => []) });
  protected readonly sites = linkedSignal<FollowSiteBuild[] | undefined, FollowSiteBuild[]>({
    source: () => (this.siteData.hasValue() ? this.siteData.value() : undefined),
    computation: (list, prev) => list ?? prev?.value ?? [],
  });

  protected siteInfo(b: FollowSiteBuild): string {
    const cls = b.ascendancy || b.className;
    return [cls ? this.data.gameName(cls, 'classes') : '', this.i18n.t('follow.src.' + b.kind)].filter(Boolean).join(' · ');
  }

  protected info(p: PobBuildProfile): string {
    const asc = p.meta?.ascendClassName;
    const cls = asc && asc !== 'None' ? asc : p.meta?.className;
    return [cls ? this.data.gameName(cls, 'classes') : '', p.meta?.level ? `${this.i18n.t('level.char')} ${p.meta.level}` : ''].filter(Boolean).join(' · ');
  }

  protected use(id: string): Promise<void> {
    return this.pick(() => this.follow.followProfile(id));
  }

  protected useSite(id: string): Promise<void> {
    return this.pick(() => this.follow.followSiteBuild(id));
  }

  private async pick(follow: () => Promise<{ ok: boolean }>): Promise<void> {
    this.busy.set(true);
    this.failed.set(false);
    this.page.clearError();
    try {
      this.failed.set(!(await follow()).ok);
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  protected async openFile(): Promise<void> {
    const before = new Set(this.pob.profiles().map((p) => p.id));
    this.busy.set(true);
    try {
      const prof = await this.pob.addProfileFromXml();
      if (!prof) return;
      await this.use(prof.id);
      // Not a PoB2 build: it does not stay in the list.
      if (this.failed() && !before.has(prof.id)) await this.follow.removeProfile(prof.id);
    } finally {
      this.busy.set(false);
    }
  }

  // The clicked button is replaced: focus goes to what took its place.
  protected open(state: WritableSignal<string>, id: string): void {
    this.editing.set('');
    this.asking.set('');
    state.set(id);
    afterNextRender(() => this.host.querySelector<HTMLElement>('li input, li .danger')?.focus(), { injector: this.injector });
  }

  protected rename(id: string, name: string): void {
    const before = this.nameOf(id);
    this.pob.renameProfile(id, name);
    this.stopEditing(id);
    // The followed build takes the new name in its page and card too.
    if (this.nameOf(id) !== before && this.pob.followedProfile()?.id === id) void this.use(id);
  }

  private nameOf(id: string): string | undefined {
    return this.pob.profiles().find((p) => p.id === id)?.name;
  }

  protected stopEditing(id: string): void {
    this.editing.set('');
    afterNextRender(() => this.host.querySelector<HTMLElement>(`[data-rename="${CSS.escape(id)}"]`)?.focus(), { injector: this.injector });
  }

  protected async removeSite(id: string): Promise<void> {
    this.asking.set('');
    await this.follow.removeSiteBuild(id);
    this.siteData.reload();
  }

  protected async remove(id: string): Promise<void> {
    this.asking.set('');
    await this.follow.removeProfile(id);
  }
}
