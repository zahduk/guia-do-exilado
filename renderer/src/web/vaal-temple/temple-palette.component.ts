import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { TempleNames } from './temple-names.service';
import { TempleRoomIconComponent } from './temple-room-icon.component';
import { BUILD_ROOMS, EVOLVED_ROOMS, SPECIAL_ROOMS, type RoomId } from './temple-types';

@Component({
  selector: 'app-temple-palette',
  imports: [TPipe, IconComponent, TempleRoomIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid">
      @for (id of base(); track id) {
        <button type="button" class="room" [class.on]="active() === id" [attr.aria-pressed]="counts() ? null : active() === id" [title]="names.room(id)" (click)="pick.emit(id)">
          @if (counts()?.get(id); as n) {
            <i>{{ n }}</i>
          }
          <app-temple-room-icon [room]="id" [mask]="mask()" />
          <span [class.long]="long.test(names.room(id))">{{ names.room(id) }}</span>
        </button>
      }
    </div>
    @if (special()) {
      <button type="button" class="link-btn fold" [attr.aria-expanded]="open()" (click)="open.set(!open())">
        <app-icon [name]="open() ? 'chevronUp' : 'chevronDown'" [size]="14" />{{ 'temple.special' | t }}
      </button>
      @if (open()) {
        <div class="grid">
          @for (id of specials; track id) {
            <button type="button" class="room" [class.on]="active() === id" [attr.aria-pressed]="active() === id" [title]="names.room(id)" (click)="pick.emit(id)">
              <app-temple-room-icon [room]="id" />
              <span [class.long]="long.test(names.room(id))">{{ names.room(id) }}</span>
            </button>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(4.2rem, 1fr));
      gap: 5px;
    }
    .room {
      position: relative;
      display: grid;
      justify-items: center;
      align-content: start;
      gap: 2px;
      min-width: 0;
      padding: 4px 0;
      border: 1px solid rgba(255, 220, 180, 0.09);
      border-radius: 10px;
      background: rgba(255, 240, 220, 0.025);
      color: var(--text-2);
      font: 600 var(--fs-xs) / 1.15 var(--font-body);
      letter-spacing: -0.03em;
      cursor: pointer;
      span {
        display: -webkit-box;
        max-width: 100%;
        overflow: hidden;
        overflow-wrap: anywhere;
        text-align: center;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }
      // Thaumaturge, Transcendent: the whole word on one line.
      .long {
        letter-spacing: -0.06em;
      }
      i {
        position: absolute;
        right: 5px;
        top: 4px;
        min-width: 18px;
        border-radius: 6px;
        background: var(--copper-2);
        color: #23160b;
        font: 700 var(--fs-xs) / 18px var(--font-body);
        text-align: center;
      }
      &:hover {
        border-color: var(--copper-dim);
        color: #fff;
      }
      &:focus-visible {
        outline: 2px solid var(--copper);
        outline-offset: 1px;
      }
      &.on {
        border-color: var(--copper);
        background: linear-gradient(180deg, #4a2f1c, #2a1a10);
        color: #fbe6cc;
      }
    }
    .fold {
      padding-top: 6px;
    }
    .fold + .grid {
      margin-top: 8px;
    }
  `,
})
export class TemplePaletteComponent {
  protected readonly names = inject(TempleNames);
  readonly active = input<RoomId | null>(null);
  readonly mask = input(15);
  // Shown as a badge when the list adds cards instead of picking a brush.
  readonly counts = input<ReadonlyMap<RoomId, number> | null>(null);
  readonly rooms = input<readonly RoomId[] | null>(null);
  readonly special = input(false);
  // Free placement also offers the rooms a Garrison turns into.
  readonly evolved = input(false);
  readonly open = model(false);
  readonly pick = output<RoomId>();

  protected readonly specials = SPECIAL_ROOMS;
  protected readonly long = /\S{11}/;
  protected readonly base = computed<readonly RoomId[]>(() => this.rooms() ?? (this.evolved() ? [...BUILD_ROOMS, ...EVOLVED_ROOMS] : BUILD_ROOMS));
}
