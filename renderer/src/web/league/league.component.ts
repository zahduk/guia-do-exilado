import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18n, TPipe } from '../i18n/i18n';
import { ToolsService } from '../tools/tools.service';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent } from '../ui/page-head.component';
import {
  ATLAS_CASTLES,
  CAMPAIGN_BATTLES,
  CAMPAIGN_POIS,
  FACTIONS,
  FORGEMARK_MATERIALS,
  KNOWN_COUNTERS,
  LEAGUE_DATA_DATE,
  MAX_COMMANDERS,
  TOTAL_CHALLENGES,
  type FactionId,
} from './conquerors-data';
import {
  canAddCommander,
  commanderLeftMs,
  nextRewardAt,
  parseLeagueState,
  rewardsEarned,
  type Commander,
  type LeagueState,
} from './conquerors-logic';

const KEY = 'gde-league-conquerors';
const TICK_MS = 15_000;

@Component({
  selector: 'app-league',
  imports: [TPipe, FormsModule, IconComponent, PageHeadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './league.component.html',
  styleUrl: './league.component.scss',
})
export class LeagueComponent {
  private readonly tools = inject(ToolsService);
  private readonly i18n = inject(I18n);

  protected readonly factions = FACTIONS;
  protected readonly counters = KNOWN_COUNTERS;
  protected readonly materials = FORGEMARK_MATERIALS;
  protected readonly dataDate = LEAGUE_DATA_DATE;
  protected readonly battlesTotal = CAMPAIGN_BATTLES;
  protected readonly pois = CAMPAIGN_POIS;
  protected readonly castles = ATLAS_CASTLES;
  protected readonly challengesTotal = TOTAL_CHALLENGES;
  protected readonly maxCommanders = MAX_COMMANDERS;

  protected readonly state = signal<LeagueState>(parseLeagueState(localStorage.getItem(KEY)));
  private readonly now = signal(Date.now());

  protected readonly newName = signal('');
  protected readonly newMinutes = signal<number | null>(30);
  protected readonly newNote = signal('');

  protected readonly nextReward = computed(() => nextRewardAt(this.state().challengesDone));
  protected readonly rewards = computed(() => rewardsEarned(this.state().challengesDone));
  protected readonly canAdd = computed(() => canAddCommander(this.state()));

  constructor() {
    const t = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  private save(next: LeagueState): void {
    this.state.set(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Full/blocked storage: the screen still works for this session.
    }
  }

  protected pickFaction(id: FactionId): void {
    this.save({ ...this.state(), faction: this.state().faction === id ? '' : id });
  }

  protected setBattles(v: unknown): void {
    const n = Math.min(CAMPAIGN_BATTLES, Math.max(0, Math.floor(Number(v) || 0)));
    this.save({ ...this.state(), battlesDone: n });
  }

  protected setChallenges(v: unknown): void {
    const n = Math.min(TOTAL_CHALLENGES, Math.max(0, Math.floor(Number(v) || 0)));
    this.save({ ...this.state(), challengesDone: n });
  }

  protected addCommander(): void {
    if (!this.canAdd()) return;
    const minutes = Math.max(0, Math.floor(this.newMinutes() ?? 0));
    const commander: Commander = {
      id: Math.random().toString(36).slice(2, 10),
      name: this.newName().trim() || this.i18n.t('league.commander.default', { n: this.state().commanders.length + 1 }),
      returnsAt: minutes > 0 ? Date.now() + minutes * 60_000 : 0,
      note: this.newNote().trim(),
    };
    this.save({ ...this.state(), commanders: [...this.state().commanders, commander] });
    this.newName.set('');
    this.newNote.set('');
  }

  protected removeCommander(id: string): void {
    this.save({ ...this.state(), commanders: this.state().commanders.filter((c) => c.id !== id) });
  }

  protected restartCommander(c: Commander): void {
    const minutes = Math.max(1, Math.floor(this.newMinutes() ?? 30));
    this.save({
      ...this.state(),
      commanders: this.state().commanders.map((x) => (x.id === c.id ? { ...x, returnsAt: Date.now() + minutes * 60_000 } : x)),
    });
  }

  // Reuses the alarms tool, so the return notice sounds like any other alarm.
  protected alarmFor(c: Commander): void {
    const left = commanderLeftMs(c);
    if (left && left > 0) this.tools.addAlarm(left, this.i18n.t('league.commander.alarm', { name: c.name }), 'swords');
  }

  protected commanderStatus(c: Commander): string {
    const left = commanderLeftMs(c, this.now());
    if (left === null) return this.i18n.t('league.commander.idle');
    if (left === 0) return this.i18n.t('league.commander.back');
    const min = Math.ceil(left / 60_000);
    return min >= 60
      ? this.i18n.t('league.commander.leftH', { h: Math.floor(min / 60), m: min % 60 })
      : this.i18n.t('league.commander.leftM', { m: min });
  }

  protected commanderBack(c: Commander): boolean {
    return commanderLeftMs(c, this.now()) === 0;
  }
}
