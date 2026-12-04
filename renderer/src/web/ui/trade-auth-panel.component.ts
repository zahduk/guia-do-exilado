import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TPipe } from '../i18n/i18n';
import { TradeAuthService } from '../background/trade-auth.service';
import { IconComponent } from './icon.component';

@Component({
  selector: 'app-trade-auth-panel',
  imports: [TPipe, IconComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-wrap" [class.compact]="compact()">
      <div class="auth-bar">
        <div class="auth-state">
          @if (auth.authenticated()) {
            <span class="pill ok">{{ 'pob.trade.auth.ok' | t }}</span>
            @if (auth.characters().length) {
              <span class="muted">{{ 'pob.trade.auth.chars' | t: { n: auth.characters().length } }}</span>
            }
          } @else if (auth.expired()) {
            <span class="pill warn">{{ 'pob.trade.auth.expired' | t }}</span>
          } @else {
            <span class="pill">{{ 'pob.trade.auth.anon' | t }}</span>
          }
        </div>

        <div class="auth-acts">
          <button type="button" class="btn small" [disabled]="auth.busy()" (click)="auth.openLogin()">
            <app-icon name="globe" [size]="15" /> {{ 'pob.trade.auth.loginBtn' | t }}
          </button>
          <button type="button" class="btn small" [class.primary]="!auth.authenticated()" (click)="panelOpen.set(!panelOpen())">
            <app-icon name="sliders" [size]="15" /> {{ 'pob.trade.auth.configBtn' | t }}
          </button>
          @if (auth.hasSession()) {
            <button type="button" class="btn small" [disabled]="auth.busy()" (click)="clear()">
              {{ 'pob.trade.auth.clearBtn' | t }}
            </button>
          }
        </div>
      </div>

      @if (panelOpen()) {
        <div class="auth-drawer">
          <p class="hint">{{ 'pob.trade.auth.hint' | t }}</p>
          <div class="inp-row">
            <input
              type="password"
              autocomplete="off"
              [ngModel]="tokenInput()"
              (ngModelChange)="tokenInput.set($event)"
              (keydown.enter)="save()"
              [placeholder]="'pob.trade.auth.ph' | t"
            />
            <button type="button" class="btn small primary" [disabled]="auth.busy() || !tokenInput().trim()" (click)="save()">
              {{ 'pob.trade.auth.saveBtn' | t }}
            </button>
          </div>
          @if (auth.error()) {
            <p class="err">{{ auth.error() }}</p>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .auth-wrap {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px solid var(--line);
      background: #14100c;
      &.compact {
        padding: 10px 12px;
      }
    }
    .auth-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .auth-state {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: var(--fs-xs);
      border: 1px solid var(--line-2);
      color: var(--muted);
      background: #100d0a;
      &.ok {
        color: var(--ok);
        border-color: rgba(127, 209, 139, 0.4);
        background: rgba(127, 209, 139, 0.08);
      }
      &.warn {
        color: var(--warn);
        border-color: rgba(240, 160, 75, 0.45);
        background: rgba(240, 160, 75, 0.09);
      }
    }
    .muted {
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .auth-acts {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .auth-drawer {
      padding-top: 8px;
      border-top: 1px solid var(--line);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .hint {
      margin: 0;
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .inp-row {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
      input {
        flex: 1;
        min-width: 220px;
        font-size: var(--fs-sm);
      }
    }
    .err {
      margin: 0;
      font-size: var(--fs-xs);
      color: var(--danger);
    }
  `,
})
export class TradeAuthPanelComponent implements OnInit {
  readonly compact = input(false);
  protected readonly auth = inject(TradeAuthService);
  protected readonly panelOpen = signal(false);
  protected readonly tokenInput = signal('');

  ngOnInit(): void {
    void this.auth.ensureLoaded();
  }

  protected async save(): Promise<void> {
    const ok = await this.auth.saveSession(this.tokenInput());
    if (ok) {
      this.tokenInput.set('');
      this.panelOpen.set(false);
    }
  }

  protected async clear(): Promise<void> {
    await this.auth.clearSession();
    this.tokenInput.set('');
  }
}
