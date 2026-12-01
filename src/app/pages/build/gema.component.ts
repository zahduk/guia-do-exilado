import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { GemaExplicada } from '../../core/build/gemas/gemas';
import { I18n, TPipe } from '../../core/i18n/i18n';
import { IconeDaGemaComponent, MarcaComponent } from './item-do-jogo.component';

/** Os dois nomes da gema: o do idioma do app em destaque e o em inglês embaixo (quando são diferentes). */
export function nomesDaGema(g: GemaExplicada, lang: string): { nome: string; ingles: string | null } {
  return g.nomePt && lang === 'pt-BR' && g.nomePt !== g.nomeIngles ? { nome: g.nomePt, ingles: g.nomeIngles } : { nome: g.nomeIngles, ingles: null };
}

/**
 * Uma gema no encaixe, como no jogo: só o ícone. Ao passar o mouse (ou focar), abre o cartão com os nomes,
 * o que a gema faz e como usar. Com `tem`, marca se você já tem a gema.
 */
@Component({
  selector: 'app-gema',
  imports: [TPipe, IconeDaGemaComponent, MarcaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let g = gema();
    <button
      type="button"
      class="encaixe"
      [class.suporte]="g.papel === 'suporte'"
      [class.principal]="principal()"
      [class.falta]="tem() === false"
      [style.width.px]="tamanho()"
      [style.height.px]="tamanho()"
      (mouseenter)="posicionar($event)"
      (focus)="posicionar($event)"
    >
      <app-icone-gema [nome]="g.nomeIngles" [tamanho]="tamanho() - 8" />
      <span class="sr-only">{{ nomes().nome }}</span>
    </button>
    @if (tem() !== null) {
      <app-marca class="marca" [tem]="tem()!" [tamanho]="15" />
    }

    <div class="cartao" role="tooltip">
      <header>
        <div class="nome">{{ nomes().nome }}</div>
        @if (nomes().ingles; as en) {
          <div class="ingles">{{ en }}</div>
        }
        <div class="papel">{{ (principal() ? 'build.gems.main' : 'build.roleOne.' + g.papel) | t }}</div>
      </header>
      @if (g.explicacao) {
        <p class="texto">
          @if (g.descricaoOficial) {
            <em>{{ 'build.open.officialDesc' | t }}</em>
          }
          {{ g.explicacao }}
        </p>
      }
      @if (g.comoUsar) {
        <p class="texto como">
          <b>{{ 'build.open.howToUse' | t }}</b> {{ g.comoUsar }}
        </p>
      }
      @if (tem() !== null) {
        <p class="estado" [class.ok]="tem()">{{ (tem() ? 'build.gems.have' : 'build.gems.notYet') | t }}</p>
      }
    </div>
  `,
  styleUrl: './gema.component.scss',
  host: { '[class]': 'lado()' },
})
export class GemaComponent {
  private i18n = inject(I18n);
  readonly gema = input.required<GemaExplicada>();
  readonly tamanho = input(44);
  /** Você tem a gema? null = não comparar. */
  readonly tem = input<boolean | null>(null);
  readonly principal = input(false);

  protected readonly nomes = computed(() => nomesDaGema(this.gema(), this.i18n.lang()));
  protected readonly lado = signal('dir');

  /** Abre o cartão do lado em que cabe: direita/esquerda, e para cima na metade de baixo da janela. */
  protected posicionar(e: Event): void {
    const caixa = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const h = caixa.right + 380 > window.innerWidth ? 'esq' : 'dir';
    this.lado.set(caixa.top > window.innerHeight / 2 ? `${h} acima` : h);
  }
}
