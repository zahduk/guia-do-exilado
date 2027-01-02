import { Injectable, type Signal, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { BuildsService, type BuildCreator } from '../builds/builds.service';
import { I18n } from '../i18n/i18n';
import { ContentFeedService } from '../submissions/content-feed.service';
import { guideOf, merged } from '../submissions/content-blocks';
import { type Guide, type GuideCategory, type GuideLevel } from './guide-types';
import { pagesOf, searchesOf } from './guide-layout';
import { guidesFor } from './guides-index';

export const KEY = 'gde.guides.v1';

export const KEY2 = 'gde.guides.v2';

export interface Seg {
  t: string;
  b: boolean;
}

export interface Saved {
  fav: string[];
  later: string[];
  recent: string[];
  done: string[];
}

export type View = 'all' | 'fav' | 'later' | 'recent';

@Injectable()
export class GuidesState {
  private game = inject(DataService);
  private i18n = inject(I18n);
  private builds = inject(BuildsService);

  private feed = inject(ContentFeedService);

  readonly all = computed<Guide[]>(() => {
    const lang = this.i18n.lang();
    const inside = guidesFor(lang);
    const byId = new Map(inside.map((g) => [g.id, g]));
    const { bodies, images, bodyErrors } = this.feed;
    const sent = this.feed.guides().map((g) => {
      const copy = byId.get(g.id);
      // The text did not come: the copy inside the app is better than an error.
      const item = copy && bodyErrors()[g.hash] ? copy : guideOf(g, bodies()[g.hash], images(), lang, copy);
      return { item, order: g.order, foreign: !g.other && g.lang !== lang };
    });
    return merged(inside, sent, this.feed.gone());
  });

  readonly openId = signal<string | null>(null);

  readonly chapter = signal(0);

  readonly query = signal('');

  readonly cat = signal<GuideCategory | 'all'>('all');
  readonly level = signal<GuideLevel | null>(null);
  readonly creatorId = signal('');
  readonly view = signal<View>('all');
  // Last part opened of each guide.
  readonly progress = signal<Record<string, number>>(this.loadProgress());
  readonly saved = signal<Saved>(this.loadSaved());
  readonly copiedPattern = signal('');
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;

  // One timer for all searches: the one before must not clear the new "Copied" early.
  showCopied(pattern: string): void {
    this.copiedPattern.set(pattern);
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => this.copiedPattern.set(''), 1600);
  }
  // Preview and approval: also what a reader only gets in the other game language or through a screen reader.
  readonly showAll = signal(false);
  private readonly latest = computed<Guide | null>(() => this.all().find((g) => g.id === this.openId()) ?? null);
  // A new version only takes the place of the one being read when its text is here.
  readonly guide: Signal<Guide | null> = linkedSignal<Guide | null, Guide | null>({
    source: this.latest,
    computation: (now, before) => {
      const was = before?.value;
      return now && was?.id === now.id && this.hasText(was) && !this.hasText(now) ? was : now;
    },
  });

  private readonly openHash = computed(() => this.latest()?.hash);
  // Also when the open guide gets a new version from a refreshed list.
  private readonly loadOpen = effect(() => {
    if (this.openHash()) untracked(() => this.loadBody());
  });

  // The words can be in a guide that was not opened yet.
  private readonly loadSearched = effect(() => {
    if (this.query().trim()) void this.feed.loadTexts();
  });

  // A new version of the open guide may have fewer chapters.
  private readonly inside = effect(() => {
    const last = (this.guide()?.chapters.length ?? Infinity) - 1;
    if (this.chapter() > last) this.chapter.set(last);
  });

  // '' = the text is here; 'loading'; else what went wrong.
  readonly bodyState = computed(() => {
    const g = this.guide();
    return !g || this.hasText(g) ? '' : this.feed.bodyErrors()[g.hash!] || 'loading';
  });

  readonly isAbout = computed(() => this.chapter() < 0);

  readonly pages = computed(() => pagesOf(this.guide()?.chapters ?? []));
  // -1 = "About".
  readonly pageAt = computed(() => this.pages().findIndex((p) => p.items.some((i) => i.at === this.chapter())));

  // Farm guides keep the searches of the strategy beside the text: they are copied again at every visit to the stash.
  readonly searches = computed(() => {
    const g = this.guide();
    if (g?.category !== 'farm' || this.isAbout() || this.bodyState()) return [];
    const page = this.pages()[this.pageAt()];
    return searchesOf(page?.title ? page.items.map((i) => g.chapters[i.at]) : g.chapters);
  });

  // Chapter to bring to the top of the screen; a new object at every request.
  readonly jump = signal<object>({});

  readonly hasFilter = computed(() => !!this.query().trim() || this.cat() !== 'all' || !!this.level() || !!this.creatorId() || this.view() !== 'all');

  private loadProgress(): Record<string, number> {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      return Object.fromEntries(Object.entries(v).filter(([, n]) => Number.isInteger(n)));
    } catch {
      return {};
    }
  }

  private loadSaved(): Saved {
    try {
      const v = JSON.parse(localStorage.getItem(KEY2) ?? '{}') as Partial<Saved>;
      const arr = (x: unknown): string[] => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : []);
      return { fav: arr(v.fav), later: arr(v.later), recent: arr(v.recent), done: arr(v.done) };
    } catch {
      return { fav: [], later: [], recent: [], done: [] };
    }
  }

  isDone(id: string): boolean {
    return this.saved().done.includes(id);
  }

  // Part a guide was left at, or -1 when it was not started or is done.
  stoppedAt(g: Guide): number {
    const at = this.progress()[g.id] ?? -1;
    return at >= 0 && !this.isDone(g.id) ? Math.min(at, g.chapters.length - 1) : -1;
  }

  private hasText(g: Guide): boolean {
    return !g.hash || !!this.feed.bodies()[g.hash];
  }

  loadBody(): void {
    const hash = this.openHash();
    if (hash) void this.feed.loadBody(hash);
  }

  open(g: Guide): void {
    this.openId.set(g.id);
    this.chapter.set(this.stoppedAt(g));
    this.jump.set({});
    this.saved.update((s) => ({ ...s, recent: [g.id, ...s.recent.filter((i) => i !== g.id)].slice(0, 20) }));
  }

  go(i: number): void {
    this.reach(i);
    this.jump.set({});
  }

  // Also when the reader gets there by scrolling.
  reach(i: number): void {
    this.chapter.set(i);
    this.finish(i);
  }

  finish(i: number): void {
    const g = this.guide();
    if (g && i === g.chapters.length - 1) {
      this.saved.update((s) => (s.done.includes(g.id) ? s : { ...s, done: [...s.done, g.id] }));
    }
  }

  isFav(id: string): boolean {
    return this.saved().fav.includes(id);
  }

  isLater(id: string): boolean {
    return this.saved().later.includes(id);
  }

  toggle(list: 'fav' | 'later', id: string): void {
    this.saved.update((s) => ({ ...s, [list]: s[list].includes(id) ? s[list].filter((i) => i !== id) : [...s[list], id] }));
  }

  creator(id: string): BuildCreator | undefined {
    return this.builds.creator(id);
  }

  link(url: string): void {
    if (url) void bridge.files.openExternal(url);
  }

  // Without innerHTML.
  segs(text: string): Seg[] {
    return this.game.localize(text).split('**').map((t, i) => ({ t, b: i % 2 === 1 }));
  }

  rarityLabel(r: string): string {
    return this.game.term('rarity.' + r);
  }

  gn(name: string): string {
    return this.game.gameName(name);
  }

  loc(text: string): string {
    return this.game.localize(text);
  }
}
