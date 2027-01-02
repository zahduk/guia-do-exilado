import { ChangeDetectionStrategy, Component, OnDestroy, computed, input, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { TPipe } from '../i18n/i18n';

const LABEL_STAYS_MS = 700;
const ANSWER_WAIT_MS = 1000;

// Bottom corner of an overlay: pulling it changes the size, two clicks bring 100% back. The main process follows the mouse.
@Component({
  selector: 'app-resize-grip',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.left]': 'left()',
    '[class.on]': 'pulling()',
    '(pointerdown)': '$event.stopPropagation()',
    '(mousedown)': 'down($event)',
    '(dblclick)': 'reset($event)',
  },
  template: `
    <span class="hit" [title]="pulling() ? '' : ('ov.resize' | t)">
      <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <path d="M12.5 3 3 12.5M12.5 8 8 12.5" />
      </svg>
    </span>
    @if (percent(); as p) {
      <span class="pct">{{ p }}%</span>
    }
  `,
  styles: `
    :host {
      position: absolute;
      right: 0;
      /* In sight even when a new row makes the card taller than the window. */
      bottom: max(0px, 100% - 100vh);
      z-index: 6;
      cursor: nwse-resize;
    }
    :host(.left) {
      right: auto;
      left: 0;
      cursor: nesw-resize;
    }
    /* Over the whole window while it is pulled, so the cursor does not flicker over what is under it. */
    :host(.on)::before {
      content: '';
      position: fixed;
      inset: 0;
    }
    .hit {
      position: relative;
      display: grid;
      place-items: end;
      width: var(--grip, 22px);
      height: var(--grip, 22px);
      padding: 0 2px 2px 0;
      color: #e39a56;
      opacity: 0.45;
      transition: opacity 0.14s;
    }
    :host(.left) .hit {
      transform: scaleX(-1);
    }
    :host(:hover) .hit,
    :host(.on) .hit {
      color: #ffb877;
      opacity: 1;
    }
    svg {
      display: block;
      width: min(14px, var(--grip, 22px) - 4px);
    }
    .pct {
      position: absolute;
      right: 24px;
      bottom: 5px;
      padding: 1px 8px;
      border: 1px solid #d08a4c;
      border-radius: 7px;
      background: #0e0b09;
      color: #ffcf9f;
      font: 600 14px/19px var(--font-body);
      text-shadow: none;
      white-space: nowrap;
      pointer-events: none;
    }
    :host(.left) .pct {
      right: auto;
      left: 24px;
    }
  `,
})
export class ResizeGripComponent implements OnDestroy {
  // Null: the side the main process says.
  readonly onLeft = input<boolean | null>(null);
  readonly pulling = signal(false);
  private readonly side = signal(false);
  readonly left = computed(() => this.onLeft() ?? this.side());
  protected readonly percent = signal(0);
  private labelTimer: ReturnType<typeof setTimeout> | undefined;
  private answerTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly off = [bridge.overlay.onSide((left) => this.side.set(left)), bridge.overlay.onResizing((size) => this.show(size))];

  constructor() {
    bridge.overlay.askSide();
  }

  private show(size: number | null): void {
    clearTimeout(this.labelTimer);
    clearTimeout(this.answerTimer);
    this.pulling.set(size !== null);
    if (size !== null) this.percent.set(Math.round(size * 100));
    else this.labelTimer = setTimeout(() => this.percent.set(0), LABEL_STAYS_MS);
  }

  protected down(e: MouseEvent): void {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    // Before the main process answers: a quick pull leaves the card first, and that must not close it.
    this.pulling.set(true);
    clearTimeout(this.answerTimer);
    this.answerTimer = setTimeout(() => this.pulling.set(false), ANSWER_WAIT_MS);
    bridge.overlay.resizeStart(e.clientX, e.clientY);
  }

  protected reset(e: MouseEvent): void {
    e.stopPropagation();
    bridge.overlay.resizeReset();
  }

  ngOnDestroy(): void {
    clearTimeout(this.labelTimer);
    clearTimeout(this.answerTimer);
    this.off.forEach((f) => f());
  }
}
