import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { ComparacaoDePassivas } from '../../core/build/acompanhamento/comparacao';
import { atributosDiferentes, proximosPontos, resumirArvore, type Passiva } from '../../core/build/arvore/arvore';
import { TPipe } from '../../core/i18n/i18n';
import { ArvoreComponent } from './arvore.component';
import { ArvoreService } from './arvore.service';
import { MarcaComponent } from './item-do-jogo.component';

type Notavel = ComparacaoDePassivas['notaveis'][number];
type Atributo = { id: number; nome: string };

/** Quantos destinos a lista de próximos pontos mostra; o resto vira "e mais N pontos". */
const DESTINOS_NA_LISTA = 8;

/**
 * Passivas: a árvore da build como no PoB e, embaixo, os notáveis e keystones. Comparando, a árvore pinta onde
 * você está e numera os próximos pontos na ordem sugerida; embaixo, os próximos pontos por destino e o que você
 * pegou fora da build (atributo escolhido diferente só aparece em vermelho na árvore).
 */
@Component({
  selector: 'app-build-passivas',
  imports: [TPipe, MarcaComponent, ArvoreComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card arvore-card">
      <div class="arvore-topo">
        <p class="arvore-pontos">
          @for (p of pontos(); track p.chave) {
            <span>
              {{ p.chave | t }}
              @if (comparando()) {
                <b [class.abaixo]="p.seus < p.daBuild">{{ 'build.ov.ofTotal' | t: { tem: p.seus, total: p.daBuild } }}</b>
              } @else {
                <b>{{ p.daBuild }}</b>
              }
            </span>
          }
        </p>
        <ul class="legenda-arvore">
          @if (comparando()) {
            <li><i class="tem"></i>{{ 'build.tree.state.tem' | t }} <b>{{ resumo()?.tem?.length ?? '' }}</b></li>
            <li><i class="falta"></i>{{ 'build.tree.state.falta' | t }} <b>{{ resumo()?.falta?.length ?? '' }}</b></li>
            <li><i class="fora"></i>{{ 'build.tree.state.fora' | t }} <b>{{ foraTotal() }}</b></li>
          } @else {
            <li><i class="tem"></i>{{ 'build.tree.state.build' | t }}</li>
          }
        </ul>
      </div>
      @if (nosDaBuild().length) {
        <app-arvore
          [daBuild]="nosDaBuild()"
          [seus]="comparando() ? seusNos() : null"
          [ascendencia]="ascendencia()"
          [foco]="foco()"
          [numeros]="numeros()"
          [diferentes]="diferentes()"
        />
        <p class="nota arvore-ajuda">{{ (comparando() ? 'build.tree.helpCompare' : 'build.tree.help') | t }}</p>
      } @else {
        <p class="nota">{{ 'build.tree.noData' | t }}</p>
      }
    </section>

    @if (resumo(); as r) {
      <div class="arvore-listas">
        <section class="card painel">
          <h3 class="titulo">{{ 'build.tree.nextTitle' | t }}</h3>
          @if (destinos().length === 0 && faltaAscendencia().length === 0) {
            <p class="nota">{{ 'build.tree.missingNone' | t }}</p>
          } @else {
            @if (destinos().length) {
              <ol class="proximos">
                @for (d of destinos().slice(0, limite); track d.de) {
                  <li>
                    <span class="faixa">{{ d.de === d.ate ? d.de : d.de + '–' + d.ate }}</span>
                    <button type="button" (click)="focar(d.alvo)">
                      <span class="losango" [class.keystone]="d.alvo.tipo === 2"></span>{{ s.nome(d.alvo) }}
                    </button>
                    <small>{{ (d.ate - d.de + 1 === 1 ? 'build.tree.onePoint' : 'build.tree.points') | t: { n: d.ate - d.de + 1 } }}</small>
                  </li>
                }
              </ol>
              @if (pontosDepois(); as n) {
                <p class="nota">{{ 'build.tree.morePoints' | t: { n } }}</p>
              }
            }
            @if (faltaAscendencia().length) {
              <p class="set-group">{{ 'build.tree.ascMissing' | t }}</p>
              <ul class="passivas-lista">
                @for (p of faltaAscendencia(); track p.id) {
                  <li>
                    <button type="button" (click)="focar(p)"><span class="losango"></span>{{ s.nome(p) }}</button>
                  </li>
                }
              </ul>
            }
          }
        </section>
        @if (r.fora.length) {
          <section class="card painel">
            <h3 class="titulo">{{ 'build.tree.wrongTitle' | t }}</h3>
            <p class="nota">{{ 'build.tree.wrongExp' | t }}</p>
            <ul class="passivas-lista fora">
              @for (p of destaques(r.fora); track p.id) {
                <li>
                  <button type="button" (click)="focar(p)"><span class="losango" [class.keystone]="p.tipo === 2"></span>{{ s.nome(p) }}</button>
                </li>
              }
            </ul>
            @if (pequenas(r.fora); as n) {
              <p class="nota">{{ 'build.tree.smallMore' | t: { n } }}</p>
            }
          </section>
        }
      </div>
    } @else {
      <section class="card painel">
        <h3 class="titulo">{{ 'build.pass.title' | t }}</h3>
        @for (g of grupos(); track g.titulo) {
          @if (g.lista.length) {
            <p class="set-group">{{ g.titulo | t }}</p>
            <ul class="notaveis">
              @for (n of g.lista; track $index) {
                <li [class.falta]="comparar() && !n.tem">
                  @if (comparar()) {
                    <app-marca [tem]="n.tem" [tamanho]="18" />
                  } @else {
                    <span class="losango" [class.keystone]="n.keystone" aria-hidden="true"></span>
                  }
                  {{ s.nomeEm(n.nome) }}
                </li>
              }
            </ul>
          }
        }
      </section>
    }
  `,
  styleUrls: ['./comum.scss', './passivas.component.scss'],
})
export class PassivasComponent {
  protected s = inject(ArvoreService);
  protected readonly limite = DESTINOS_NA_LISTA;

  readonly passivas = input.required<ComparacaoDePassivas>();
  /** false: só o que a build pega; true: marca o que você já pegou. */
  readonly comparar = input(false);
  /** Ids das passivas da build (da árvore do PoB). */
  readonly nosDaBuild = input<number[]>([]);
  /** Ids das suas passivas; null quando o cálculo do seu personagem não tem. */
  readonly seusNos = input<number[] | null>(null);
  readonly ascendencia = input<string | null>(null);
  readonly atributosDaBuild = input<Atributo[]>([]);
  readonly seusAtributos = input<Atributo[]>([]);

  protected readonly foco = signal<{ id: number } | null>(null);

  constructor() {
    this.s.carregar();
  }

  /** A árvore só compara quando você pediu e as suas passivas foram lidas. */
  protected readonly comparando = computed(() => this.comparar() && this.seusNos() !== null);

  protected readonly pontos = computed(() => [
    { chave: 'build.pass.points', ...this.passivas().pontos },
    { chave: 'build.pass.asc', ...this.passivas().ascendencia },
  ]);

  /** Comparando: o que você tem, o que falta e o que está fora da build, pela árvore. */
  protected readonly resumo = computed(() => {
    const a = this.s.arvore();
    const seus = this.seusNos();
    if (!a || !seus || !this.comparando()) return null;
    return resumirArvore(a, new Set(this.nosDaBuild()), new Set(seus));
  });

  private readonly proximos = computed(() => {
    const a = this.s.arvore();
    const seus = this.seusNos();
    if (!a || !seus || !this.comparando()) return [];
    return proximosPontos(a, new Set(this.nosDaBuild()), new Set(seus));
  });
  protected readonly numeros = computed(() => new Map(this.proximos().map((x) => [x.passiva.id, x.ordem])));

  /** Os próximos pontos agrupados pelo destino: "1–3 → Encarnação Entrópica". */
  protected readonly destinos = computed(() => {
    const grupos: { alvo: Passiva; de: number; ate: number }[] = [];
    for (const x of this.proximos()) {
      const ultimo = grupos.at(-1);
      if (ultimo && ultimo.alvo.id === x.alvo.id) ultimo.ate = x.ordem;
      else grupos.push({ alvo: x.alvo, de: x.ordem, ate: x.ordem });
    }
    return grupos;
  });
  protected readonly pontosDepois = computed(() => {
    const resto = this.destinos().slice(DESTINOS_NA_LISTA);
    return resto.reduce((s, d) => s + d.ate - d.de + 1, 0);
  });
  /** A ascendência não entra na ordem (vem dos desafios), mas o que falta dela aparece. */
  protected readonly faltaAscendencia = computed(() =>
    (this.resumo()?.falta ?? []).filter((p) => p.ascendencia && (p.tipo === 1 || p.tipo === 2)),
  );

  protected readonly diferentes = computed(() =>
    this.comparando() ? atributosDiferentes(this.atributosDaBuild(), this.seusAtributos()) : [],
  );
  protected readonly foraTotal = computed(() => (this.resumo()?.fora.length ?? 0) + this.diferentes().length);

  /** Keystones, notáveis e encaixes de joia; as pequenas viram só um número. */
  protected destaques(lista: Passiva[]): Passiva[] {
    return lista
      .filter((p) => p.tipo === 1 || p.tipo === 2 || p.tipo === 3)
      .sort((a, b) => b.tipo - a.tipo || a.nome.localeCompare(b.nome));
  }
  protected pequenas(lista: Passiva[]): number {
    return lista.filter((p) => p.tipo === 0).length;
  }

  protected focar(p: Passiva) {
    this.foco.set({ id: p.id });
  }

  protected readonly grupos = computed(() => {
    const n = this.passivas().notaveis;
    const ordem = (lista: Notavel[]) => (this.comparar() ? [...lista.filter((x) => !x.tem), ...lista.filter((x) => x.tem)] : lista);
    return [
      { titulo: 'build.pass.keystones', lista: ordem(n.filter((x) => x.keystone)) },
      { titulo: 'build.pass.asc', lista: ordem(n.filter((x) => x.ascendencia && !x.keystone)) },
      { titulo: 'build.pass.notables', lista: ordem(n.filter((x) => !x.ascendencia && !x.keystone)) },
    ];
  });
}
