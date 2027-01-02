import { Injectable, computed, inject, signal, untracked } from '@angular/core';
import { bridge, type GuideContent, type PublicBuild, type PublicCreator, type PublicGuide } from '../background/bridge';
import { I18n } from '../i18n/i18n';
import { imagesOf } from './content-blocks';

const AT_ONCE = 4;

async function eachOf(list: readonly string[], run: (hash: string) => Promise<void>): Promise<void> {
  const queue = [...list];
  const next = async (): Promise<void> => {
    for (let h = queue.shift(); h; h = queue.shift()) await run(h);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
}

// Guides and builds of creators, already checked by the main process. Asked when Guides or Builds is opened, never on a timer.
@Injectable({ providedIn: 'root' })
export class ContentFeedService {
  private readonly i18n = inject(I18n);
  // Whether this copy of the app can receive (and so also send) them.
  readonly enabled = signal(false);
  readonly guides = signal<PublicGuide[]>([]);
  readonly builds = signal<PublicBuild[]>([]);
  readonly creators = signal<PublicCreator[]>([]);
  readonly gone = signal<string[]>([]);
  readonly loading = signal(false);
  readonly readAt = signal(0);
  // When the newest item of this list was published.
  readonly newest = computed(() => Math.max(0, ...[...this.guides(), ...this.builds()].map((i) => i.at)));
  readonly images = signal<Record<string, string>>({});
  readonly bodies = signal<Record<string, GuideContent>>({});
  readonly bodyErrors = signal<Record<string, string>>({});
  private readonly asked = new Set<string>();
  private readonly searched = new Set<string>();

  // false: the list could not be read now.
  async load(force = false): Promise<boolean> {
    this.loading.set(true);
    const r = await bridge.content.list(force).catch(() => null);
    this.loading.set(false);
    if (!r?.ok) return false;
    this.enabled.set(r.data.enabled);
    this.readAt.set(r.data.readAt);
    this.guides.set(r.data.guides);
    this.builds.set(r.data.builds);
    this.creators.set(r.data.creators);
    this.gone.set(r.data.gone);
    // Another try for what did not come. Not when a text that failed is what asked for the list: it would go around forever.
    if (!force) this.bodyErrors.set({});
    this.searched.clear();
    await this.loadImages(r.data.guides.map((g) => g.cover));
    return !r.data.offline;
  }

  async loadBody(hash: string): Promise<void> {
    const have = this.bodies()[hash];
    // Again for the images that failed the first time.
    if (have) return this.loadImages(imagesOf(have));
    this.bodyErrors.update((e) => ({ ...e, [hash]: '' }));
    const r = await bridge.content.guide(hash).catch(() => null);
    if (r?.ok && r.data) {
      const body = r.data;
      this.bodies.update((b) => ({ ...b, [hash]: body }));
      await this.loadImages(imagesOf(body));
      return;
    }
    this.bodyErrors.update((e) => ({ ...e, [hash]: this.i18n.t(r?.ok ? 'content.gone' : 'content.offline') }));
    // Changed or taken down since the list was read.
    if (r?.ok) await this.load(true);
  }

  // The text of every guide in the list, for the search. One that does not come is asked for again with the next list.
  async loadTexts(): Promise<void> {
    const have = untracked(this.bodies);
    const missing = this.guides().flatMap((g) => (have[g.hash] || this.searched.has(g.hash) ? [] : [g.hash]));
    for (const h of missing) this.searched.add(h);
    await eachOf(missing, async (hash) => {
      const r = await bridge.content.guide(hash).catch(() => null);
      const body = r?.ok ? r.data : null;
      if (body) this.bodies.update((b) => ({ ...b, [hash]: body }));
    });
  }

  private async loadImages(hashes: string[]): Promise<void> {
    const missing = hashes.filter((h) => h && !this.asked.has(h));
    for (const h of missing) this.asked.add(h);
    await eachOf(missing, async (hash) => {
      const r = await bridge.content.image(hash).catch(() => null);
      const src = r?.ok ? r.data : null;
      if (src) this.images.update((m) => ({ ...m, [hash]: src }));
      else this.asked.delete(hash);
    });
  }
}
