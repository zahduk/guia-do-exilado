import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { GemasDoConjunto } from '../../core/build/build/resumo-do-conjunto';
import type { GemaExplicada } from '../../core/build/gemas/gemas';
import { I18n, TPipe } from '../../core/i18n/i18n';
import { GemaComponent, nomesDaGema } from './gema.component';

type Grupo = GemasDoConjunto['grupos'][number];

/**
 * Um link do jogo numa linha: a skill com os nomes e, ao lado, os suportes ligados a ela. O que cada gema faz
 * fica no cartão ao passar o mouse. `compacto` mostra os suportes só com o ícone (para a Visão geral).
 * Com `suas` (as gemas que você tem), marca cada gema com tem/falta.
 */
@Component({
  selector: 'app-link-de-gemas',
  imports: [TPipe, GemaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let g = grupo();
    @let n = nomes(g.skill);
    <div class="skill">
      <app-gema [gema]="g.skill" [tamanho]="compacto() ? 46 : 54" [tem]="tem(g.skill)" [principal]="g.principal" />
      <div class="nomes">
        <span class="nome">{{ n.nome }}</span>
        @if (n.ingles) {
          <span class="ingles">{{ n.ingles }}</span>
        }
        <span class="papel" [class.principal]="g.principal">{{ (g.principal ? 'build.gems.main' : 'build.roleOne.' + g.skill.papel) | t }}</span>
      </div>
    </div>
    @if (g.suportes.length) {
      <ul class="suportes" [attr.aria-label]="'build.gems.linked' | t: { n: g.suportes.length }">
        @for (s of g.suportes; track $index) {
          @let ns = nomes(s);
          <li>
            <app-gema [gema]="s" [tamanho]="compacto() ? 36 : 40" [tem]="tem(s)" />
            @if (!compacto()) {
              <span class="nomes">
                <span class="nome">{{ ns.nome }}</span>
                @if (ns.ingles) {
                  <span class="ingles">{{ ns.ingles }}</span>
                }
              </span>
            }
          </li>
        }
      </ul>
    }
  `,
  styleUrl: './link-de-gemas.scss',
  host: { '[class.principal]': 'grupo().principal', '[class.compacto]': 'compacto()' },
})
export class LinkDeGemasComponent {
  private i18n = inject(I18n);
  readonly grupo = input.required<Grupo>();
  /** Nomes (minúsculos) das gemas que você tem; null = não comparar. */
  readonly suas = input<Set<string> | null>(null);
  readonly compacto = input(false);

  protected nomes = (g: GemaExplicada) => nomesDaGema(g, this.i18n.lang());
  protected tem(g: GemaExplicada): boolean | null {
    const suas = this.suas();
    return suas ? suas.has(g.nomeIngles.trim().toLowerCase()) : null;
  }
}
