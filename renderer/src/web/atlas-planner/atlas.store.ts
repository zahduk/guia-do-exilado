import { Injectable, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import type { SavedAtlasPlan } from '../background/models';
import { plainText } from '../background/plain-text';
import { I18n } from '../i18n/i18n';
import type { BranchLabel } from './atlas-paint';
import { cleanName, cleanNotes, cleanStageLabel, fromCode, toCode } from './atlas-codec';
import {
  buildGraph,
  diffStage,
  EMPTY_ALLOC,
  nodesDroppedIfRemoved,
  setChoice,
  shortestPath,
  searchNodes,
  summarizeBonuses,
  toggleNode,
  withBreach,
  hasRoom,
  pointsByBranch,
  totalPointsOf,
  type AtlasGraph,
} from './atlas-engine';
import { ATLAS_PRESETS, instantiatePreset } from './atlas-presets';
import type { AtlasDataset, AtlasPlan, AtlasPresetSpec, AtlasPresetVariant, AtlasStage, AtlasTreeAlloc, AtlasTreeData, AtlasTreeId } from './atlas-types';

export type AtlasTab = 'build' | 'summary' | 'presets';
export const ATLAS_SAVED_MAX = 30;
const HISTORY_MAX = 50;
const SAVE_MS = 700;
const STAGES_MAX = 12;

// Undo also goes back to the saved plan that was open; `doc` tells one plan from the next, saved or not.
interface HistoryEntry {
  readonly plan: AtlasPlan;
  readonly openId: string | null;
  readonly doc: number;
}

function emptyPlan(): AtlasPlan {
  return {
    name: '',
    notes: '',
    activeTree: 'atlas',
    stageIndex: 0,
    stages: [{ id: 's-1', label: '', trees: {} }],
  };
}

// The clock alone repeats when two are made at once.
const newId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const isSavedPlan = (s: SavedAtlasPlan | null): s is SavedAtlasPlan =>
  typeof s?.id === 'string' && typeof s.name === 'string' && typeof s.code === 'string';

@Injectable({ providedIn: 'root' })
export class AtlasStore {
  private readonly cfg = inject(ConfigService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  readonly tab = signal<AtlasTab>('build');
  readonly dataset = signal<AtlasDataset | null>(null);
  readonly loadError = signal(false);

  readonly plan = signal<AtlasPlan>(emptyPlan());
  readonly openId = signal<string | null>(null);
  readonly selectedNodeId = signal<number | null>(null);
  readonly hoveredNodeId = signal<number | null>(null);
  // The player is about to remove the open node: the tree shows what goes with it.
  readonly removing = linkedSignal({ source: this.selectedNodeId, computation: () => false });
  readonly search = signal('');
  readonly history = signal<readonly HistoryEntry[]>([]);
  readonly toast = signal('');
  readonly toastUndo = signal<(() => void) | null>(null);
  // A node chosen in the search list: the tree brings it to view.
  readonly pointed = signal<{ readonly id: number } | null>(null);

  readonly treesById = computed(() => {
    const d = this.dataset();
    const map = new Map<AtlasTreeId, AtlasTreeData>();
    if (d) for (const t of d.trees) map.set(t.id, t);
    return map;
  });

  readonly graphsById = computed(() => {
    const map = new Map<AtlasTreeId, AtlasGraph>();
    for (const [id, t] of this.treesById()) map.set(id, buildGraph(t));
    return map;
  });

  readonly activeTreeId = computed(() => this.plan().activeTree);
  readonly activeTree = computed(() => this.treesById().get(this.activeTreeId()) ?? null);
  readonly currentStage = computed<AtlasStage>(() => {
    const p = this.plan();
    return p.stages[p.stageIndex] ?? p.stages[0];
  });

  readonly prevStage = computed<AtlasStage | null>(() => {
    const p = this.plan();
    return p.stageIndex > 0 ? (p.stages[p.stageIndex - 1] ?? null) : null;
  });

  private readonly breach = computed(() => this.currentStage().trees.breach?.nodes ?? EMPTY_ALLOC.nodes);
  private readonly pointsById = computed(() => {
    const { trees } = this.currentStage();
    return new Map([...this.graphsById()].map(([id, g]) => [id, pointsByBranch(withBreach(g, this.breach()), trees[id]?.nodes ?? [])]));
  });

  readonly activeGraph = computed(() => {
    const g = this.graphsById().get(this.activeTreeId());
    return g ? withBreach(g, this.breach()) : null;
  });

  readonly activeAlloc = computed<AtlasTreeAlloc>(() => this.currentStage().trees[this.activeTreeId()] ?? EMPTY_ALLOC);
  readonly prevAlloc = computed<AtlasTreeAlloc>(() => this.prevStage()?.trees[this.activeTreeId()] ?? EMPTY_ALLOC);

  readonly stageDiff = computed(() => diffStage(this.prevAlloc().nodes, this.activeAlloc().nodes));

  readonly hoverPreview = computed<{ readonly add: readonly number[]; readonly drop: readonly number[] }>(() => {
    const g = this.activeGraph();
    const hid = this.hoveredNodeId() ?? this.selectedNodeId();
    if (!g || hid == null) return { add: [], drop: [] };
    const alloc = this.activeAlloc();
    if (alloc.nodes.includes(hid)) return { add: [], drop: this.removing() ? nodesDroppedIfRemoved(g, alloc, hid) : [] };
    const path = shortestPath(g, alloc, hid);
    if (!path || !hasRoom(g, alloc.nodes, path)) return { add: [], drop: [] };
    return { add: path, drop: [] };
  });

  // Names and bonuses follow the game language.
  readonly usePt = computed(() => this.data.namesMode() === 'pt');

  // null: no search going on.
  readonly found = computed<ReadonlySet<number> | null>(() => {
    const tree = this.activeTree();
    const q = plainText(this.search().trim());
    return tree && q.length >= 2 ? searchNodes(tree, q, plainText) : null;
  });

  readonly activeBonuses = computed(() =>
    summarizeBonuses(this.treesById(), this.currentStage().trees, this.usePt(), {
      onlyTree: this.activeTreeId(),
      prev: this.prevStage()?.trees ?? null,
    }),
  );

  readonly allBonuses = computed(() =>
    summarizeBonuses(this.treesById(), this.currentStage().trees, this.usePt(), {
      prev: this.prevStage()?.trees ?? null,
    }),
  );

  readonly canAddStage = computed(() => this.plan().stages.length < STAGES_MAX);

  readonly saved = computed(() => (this.cfg.config().atlas?.saved ?? []).filter(isSavedPlan));
  readonly full = computed(() => this.saved().length >= ATLAS_SAVED_MAX);
  readonly openSaved = computed(() => this.saved().find((s) => s.id === this.openId()) ?? null);

  readonly inspectedNode = computed(() => {
    const g = this.activeGraph();
    if (!g) return null;
    const id = this.selectedNodeId();
    return id != null ? (g.byId.get(id) ?? null) : null;
  });

  private ready = false;
  private doc = 0;
  private lastDoc = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.loadData();
    effect(() => {
      if (!this.cfg.loaded() || !this.dataset() || this.ready) return;
      untracked(() => this.restore());
      this.ready = true;
    });
    effect(() => {
      const p = this.plan();
      const oid = this.openId();
      if (!this.ready || !this.dataset()) return;
      this.saveSoon(p, oid);
    });
  }

  private async loadData(): Promise<void> {
    try {
      const res = await fetch('data/atlas-trees.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AtlasDataset;
      this.dataset.set(data);
    } catch {
      this.loadError.set(true);
    }
  }

  private restore(): void {
    const data = this.dataset();
    const saved = this.cfg.config().atlas?.current;
    if (!data || !saved?.code) return;
    const parsed = fromCode(saved.code, data);
    if (!parsed) return;
    this.plan.set(parsed);
    this.openId.set(saved.id || null);
  }

  private saveSoon(plan: AtlasPlan, openId: string | null): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const current: SavedAtlasPlan = { id: openId ?? '', name: plan.name, code: toCode(plan) };
      const prev = this.cfg.config().atlas?.current;
      if (prev?.code === current.code && prev?.id === current.id) return;
      void this.cfg.update((x) => ({ ...x, atlas: { ...(x.atlas ?? { current: null, saved: [] }), current } }));
    }, SAVE_MS);
  }

  private pushHistory(): void {
    const now: HistoryEntry = { plan: this.plan(), openId: this.openId(), doc: this.doc };
    this.history.update((h) => [...h.slice(1 - HISTORY_MAX), now]);
  }

  private replacePlan(plan: AtlasPlan, openId: string | null): void {
    this.pushHistory();
    this.doc = ++this.lastDoc;
    this.plan.set(plan);
    this.openId.set(openId);
    this.selectedNodeId.set(null);
  }

  stageName(stage: AtlasStage, idx: number): string {
    return stage.label || this.i18n.t('atlas.stage.default', { n: idx + 1 });
  }

  private showToast(msg: string, undo: (() => void) | null = null): void {
    this.toast.set(msg);
    this.toastUndo.set(undo);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.closeToast(), undo ? 6000 : 2600);
  }

  private closeToast(): void {
    this.toast.set('');
    this.toastUndo.set(null);
  }

  runToastUndo(): void {
    const undo = this.toastUndo();
    this.closeToast();
    undo?.();
  }

  pointsIn(tid: AtlasTreeId): number {
    return this.currentStage().trees[tid]?.nodes.length ?? 0;
  }

  maxIn(tid: AtlasTreeId): number {
    return (this.pointsById().get(tid) ?? []).reduce((sum, b) => sum + b.maxPoints, 0);
  }

  isOver(tid: AtlasTreeId): boolean {
    return (this.pointsById().get(tid) ?? []).some((b) => b.points > b.maxPoints);
  }

  // Name and points of each part of the Genesis Tree.
  branchLabels(tid: AtlasTreeId): readonly BranchLabel[] {
    if (!this.treesById().get(tid)?.branches) return [];
    return (this.pointsById().get(tid) ?? []).map((b) => ({
      start: b.start,
      name: this.i18n.t('atlas.branch.' + b.id),
      points: b.maxPoints ? `${b.points}/${b.maxPoints}` : '',
      bad: b.points > b.maxPoints,
    }));
  }

  // Points that the part of the open tree with this node can take.
  limitAt(nodeId: number): number {
    return this.activeGraph()?.branchOf.get(nodeId)?.maxPoints ?? 0;
  }

  selectTree(tid: AtlasTreeId): void {
    if (tid === this.plan().activeTree) return;
    this.plan.update((p) => ({ ...p, activeTree: tid }));
    this.selectedNodeId.set(null);
    this.hoveredNodeId.set(null);
  }

  selectStage(idx: number): void {
    const p = this.plan();
    if (idx < 0 || idx >= p.stages.length || idx === p.stageIndex) return;
    this.plan.set({ ...p, stageIndex: idx });
    this.selectedNodeId.set(null);
  }

  addStage(): void {
    const p = this.plan();
    if (!this.canAddStage()) return;
    this.pushHistory();
    const base = this.currentStage();
    const cloneTrees: Partial<Record<AtlasTreeId, AtlasTreeAlloc>> = {};
    for (const [k, v] of Object.entries(base.trees)) {
      if (v) cloneTrees[k as AtlasTreeId] = { nodes: [...v.nodes], choices: { ...v.choices } };
    }
    const nextStage: AtlasStage = { id: newId('s'), label: '', trees: cloneTrees };
    const stages = [...p.stages, nextStage];
    this.plan.set({ ...p, stages, stageIndex: stages.length - 1 });
  }

  renameStage(idx: number, label: string): void {
    const p = this.plan();
    if (idx < 0 || idx >= p.stages.length) return;
    const clean = cleanStageLabel(label);
    if (clean === p.stages[idx].label) return;
    this.pushHistory();
    const stages = p.stages.map((s, i) => (i === idx ? { ...s, label: clean } : s));
    this.plan.set({ ...p, stages });
  }

  removeStage(idx: number): void {
    const p = this.plan();
    if (p.stages.length <= 1 || idx < 0 || idx >= p.stages.length) return;
    this.pushHistory();
    const stages = p.stages.filter((_, i) => i !== idx);
    const stageIndex = Math.min(p.stageIndex, stages.length - 1);
    this.plan.set({ ...p, stages, stageIndex });
    this.selectedNodeId.set(null);
  }

  // As in the game: a node with options, or one already taken, opens its card. Any other is allocated right away.
  clickNode(nodeId: number): void {
    const g = this.activeGraph();
    const node = g?.byId.get(nodeId);
    if (!g || !node || node.kind === 'start') return;

    const alloc = this.activeAlloc();
    if (alloc.nodes.includes(nodeId) || node.choices?.length) {
      this.selectedNodeId.update((id) => (id === nodeId ? null : nodeId));
      return;
    }
    this.selectedNodeId.set(null);
    this.apply(toggleNode(g, alloc, nodeId), nodeId);
  }

  removeNode(nodeId: number): void {
    const g = this.activeGraph();
    const alloc = this.activeAlloc();
    if (!g || !alloc.nodes.includes(nodeId)) return;
    this.selectedNodeId.set(null);
    this.apply(toggleNode(g, alloc, nodeId), nodeId);
  }

  // Points spent to reach a node still out of the tree; null when they do not fit.
  costOf(nodeId: number): number | null {
    const g = this.activeGraph();
    const alloc = this.activeAlloc();
    const path = g && shortestPath(g, alloc, nodeId);
    return path && hasRoom(g, alloc.nodes, path) ? path.length : null;
  }

  droppedWith(nodeId: number): number {
    const g = this.activeGraph();
    return g ? nodesDroppedIfRemoved(g, this.activeAlloc(), nodeId).length : 0;
  }

  // The engine gives back the same allocation when it does not fit.
  private apply(next: AtlasTreeAlloc, nodeId: number): void {
    if (next === this.activeAlloc()) {
      this.showToast(this.i18n.t('atlas.limitReached', { n: this.limitAt(nodeId) }));
      return;
    }
    this.pushHistory();
    this.updateActiveAlloc(next);
  }

  pickChoice(nodeId: number, choiceId: number): void {
    const g = this.activeGraph();
    if (!g) return;
    const alloc = this.activeAlloc();
    this.selectedNodeId.set(null);
    if (alloc.choices[String(nodeId)] !== choiceId) this.apply(setChoice(g, alloc, nodeId, choiceId), nodeId);
  }

  private updateActiveAlloc(alloc: AtlasTreeAlloc): void {
    const p = this.plan();
    const tid = p.activeTree;
    const stages = p.stages.map((s, i) => {
      if (i !== p.stageIndex) return s;
      const trees = { ...s.trees };
      if (alloc.nodes.length) trees[tid] = alloc;
      else delete trees[tid];
      return { ...s, trees };
    });
    const overNow = () => (this.pointsById().get('genesis') ?? []).filter((b) => b.points > b.maxPoints);
    const before = overNow();
    this.plan.set({ ...p, stages });
    // The Breach tree gives points to the Genesis Tree: without them the points stay, and the player is told.
    const over = overNow().find((b) => !before.some((x) => x.id === b.id));
    if (over) this.showToast(this.i18n.t('atlas.overLimit', { tree: `${this.i18n.t('atlas.tree.genesis')} (${this.i18n.t('atlas.branch.' + over.id)})`, n: over.points, max: over.maxPoints }));
  }

  clearActiveTree(): void {
    if (!this.activeAlloc().nodes.length) return;
    this.pushHistory();
    this.updateActiveAlloc(EMPTY_ALLOC);
    this.selectedNodeId.set(null);
  }

  clearAll(): void {
    const { stages, name } = this.plan();
    this.selectedNodeId.set(null);
    if (!this.openId() && !name && stages.length === 1 && !totalPointsOf(stages[0])) return;
    this.replacePlan(emptyPlan(), null);
  }

  undo(): void {
    const prev = this.history().at(-1);
    if (!prev) return;
    this.history.update((h) => h.slice(0, -1));
    this.plan.set(prev.plan);
    this.openId.set(prev.openId);
    this.doc = prev.doc;
    this.selectedNodeId.set(null);
  }

  loadPreset(spec: AtlasPresetSpec, variant: AtlasPresetVariant): void {
    const data = this.dataset();
    if (!data) return;
    const name = `${this.i18n.t(`atlas.preset.${spec.id}`)}: ${this.i18n.t(`atlas.preset.${spec.id}.${variant.id}`)}`;
    this.replacePlan(instantiatePreset(spec, variant, data, name, this.i18n.t(`atlas.preset.${spec.id}.desc`)), null);
    this.tab.set('build');
    this.showToast(this.i18n.t('atlas.loaded', { name }));
  }

  async copyCode(): Promise<void> {
    if (!this.dataset()) return;
    const ok = await bridge.clipboard.write(toCode(this.plan())).catch(() => false);
    this.showToast(this.i18n.t(ok ? 'atlas.copied' : 'regex.copyFail'));
  }

  importCode(raw: string): boolean {
    const data = this.dataset();
    if (!data) return false;
    const parsed = fromCode(raw, data);
    if (!parsed) return false;
    this.replacePlan(parsed, null);
    this.tab.set('build');
    this.showToast(this.i18n.t('atlas.imported'));
    return true;
  }

  save(rawName: string, asNew: boolean, notes = this.plan().notes): boolean {
    const name = cleanName(rawName);
    // Without the trees the plan here is empty: it would go over the player's own.
    if (!name || !this.dataset()) return false;
    const list = this.saved();
    const editing = !asNew ? this.openSaved() : null;
    if (!editing && list.length >= ATLAS_SAVED_MAX) return false;

    const id = editing ? editing.id : newId('ap');
    const nextPlan: AtlasPlan = { ...this.plan(), name, notes: cleanNotes(notes) };
    const entry: SavedAtlasPlan = { id, name, code: toCode(nextPlan) };
    const nextList = editing ? list.map((x) => (x.id === id ? entry : x)) : [entry, ...list];

    this.plan.set(nextPlan);
    this.openId.set(id);
    // Undoing a point after saving is still the same saved plan.
    this.history.update((h) => h.map((e) => (e.doc === this.doc ? { ...e, openId: id, plan: { ...e.plan, name, notes: nextPlan.notes } } : e)));
    void this.cfg.update((x) => ({
      ...x,
      atlas: { ...(x.atlas ?? { current: null, saved: [] }), current: entry, saved: nextList },
    }));
    this.showToast(this.i18n.t('atlas.savedToast', { name }));
    return true;
  }

  openSavedPlan(entry: SavedAtlasPlan): void {
    const data = this.dataset();
    if (!data) return;
    const parsed = fromCode(entry.code, data);
    if (!parsed) return;
    this.replacePlan({ ...parsed, name: entry.name }, entry.id);
    this.tab.set('build');
  }

  deleteSavedPlan(id: string): void {
    const at = this.saved().findIndex((x) => x.id === id);
    if (at < 0) return;
    const entry = this.saved()[at];
    const { doc } = this;
    const wasOpen = this.openId() === id;
    if (wasOpen) this.openId.set(null);
    this.setSaved((list) => list.filter((x) => x.id !== id));
    this.showToast(this.i18n.t('atlas.saved.deleted', { name: entry.name }), () => {
      this.setSaved((list) => [...list.slice(0, at), entry, ...list.slice(at)]);
      if (!wasOpen) return;
      this.history.update((h) => h.map((e) => (e.doc === doc && e.openId === null ? { ...e, openId: id } : e)));
      if (this.doc === doc && this.openId() === null) this.openId.set(id);
    });
  }

  private setSaved(edit: (list: readonly SavedAtlasPlan[]) => SavedAtlasPlan[]): void {
    void this.cfg.update((x) => ({ ...x, atlas: { ...(x.atlas ?? { current: null, saved: [] }), saved: edit((x.atlas?.saved ?? []).filter(isSavedPlan)) } }));
  }

  presetSpecs(): readonly AtlasPresetSpec[] {
    return ATLAS_PRESETS;
  }
}
