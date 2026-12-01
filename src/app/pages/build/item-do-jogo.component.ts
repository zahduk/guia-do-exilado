import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { arteDaGema, arteDaRuna, arteDoItem } from '../../core/build/itens/arte';
import type { ItemEquipado, LinhaDeMod } from '../../core/build/motor-pob/motor-pob';
import { TPipe } from '../../core/i18n/i18n';
import { BuildService } from './build.service';

export type Raridade = 'normal' | 'magic' | 'rare' | 'unique';

export function raridade(item: Pick<ItemEquipado, 'raridade'>): Raridade {
  switch (item.raridade) {
    case 'MAGIC':
      return 'magic';
    case 'RARE':
      return 'rare';
    case 'UNIQUE':
    case 'RELIC':
      return 'unique';
    default:
      return 'normal';
  }
}

/** Nome que o jogo mostra: o do único, o nome do raro, ou a base (o PoB chama o raro sem nome de "New Item"). */
export function tituloDoItem(item: ItemEquipado): string {
  if (raridade(item) === 'unique') return item.nome;
  return item.titulo && item.titulo !== 'New Item' ? item.titulo : (item.base ?? item.nome);
}

/** Certo (verde) e falta (vermelho), os dois sinais da comparação com a build. */
@Component({
  selector: 'app-marca',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tem()) {
      <svg [attr.width]="tamanho()" [attr.height]="tamanho()" viewBox="0 0 20 20" class="certo" role="img" [attr.aria-label]="'build.have' | t">
        <circle cx="10" cy="10" r="10" />
        <path d="M5.6 10.3l3 3 5.8-6.4" />
      </svg>
    } @else {
      <svg [attr.width]="tamanho()" [attr.height]="tamanho()" viewBox="0 0 20 20" class="falta" role="img" [attr.aria-label]="'build.missing' | t">
        <circle cx="10" cy="10" r="9.25" />
        <path d="M7 7l6 6M13 7l-6 6" />
      </svg>
    }
  `,
  styles: `
    :host { display: inline-flex; flex: none; }
    .certo circle { fill: var(--ok); }
    .certo path { fill: none; stroke: #10190f; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .falta circle { fill: rgba(236, 106, 90, 0.12); stroke: var(--danger); stroke-width: 1.5; }
    .falta path { stroke: var(--danger); stroke-width: 1.8; stroke-linecap: round; }
  `,
})
export class MarcaComponent {
  readonly tem = input.required<boolean>();
  readonly tamanho = input(20);
}

/** Imagem do jogo (poe2db, guardada no computador); sem imagem, a inicial do nome. */
@Component({
  selector: 'app-arte',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (src() && !falhou()) {
      <img [src]="src()" alt="" draggable="false" (error)="falhou.set(true)" />
    } @else {
      <span class="inicial" aria-hidden="true">{{ nome().slice(0, 1) }}</span>
    }
  `,
  styles: `
    :host { display: block; width: 100%; height: 100%; }
    img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .inicial {
      display: grid; place-items: center; width: 100%; height: 100%;
      font-family: var(--font-title); color: var(--muted);
      border: 1px dashed var(--line-2); border-radius: 6px;
    }
  `,
})
export class ArteComponent {
  readonly src = input<string | null>(null);
  readonly nome = input('');
  protected readonly falhou = signal(false);
}

@Component({
  selector: 'app-icone-gema',
  imports: [ArteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-arte [src]="src()" [nome]="nome() ?? '?'" />`,
  styles: `:host { display: inline-block; flex: none; }`,
  host: { '[style.width.px]': 'tamanho()', '[style.height.px]': 'tamanho()' },
})
export class IconeDaGemaComponent {
  readonly nome = input<string | null>(null);
  readonly tamanho = input(32);
  protected readonly src = computed(() => arteDaGema(this.nome()));
}

/** Ícone do item; o cartão do item (como no jogo) aparece ao passar o mouse ou focar. */
@Component({
  selector: 'app-icone-item',
  imports: [ArteComponent, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-do-jogo.component.html',
  styleUrl: './item-do-jogo.component.scss',
  host: { '[class]': "'r-' + tipo() + ' ' + lado()" },
})
export class IconeDoItemComponent {
  protected b = inject(BuildService);
  readonly item = input.required<ItemEquipado>();
  readonly tamanho = input(64);

  protected readonly tipo = computed(() => raridade(this.item()));
  protected readonly titulo = computed(() => tituloDoItem(this.item()));
  /** Nomes em português ao lado dos em inglês: o do único (ou da base, no item comum) e o da base. */
  protected readonly tituloPt = computed(() => {
    const t = this.tipo();
    if (t === 'unique') return this.b.nomeDoItemPt(this.titulo(), 'uniques');
    return this.titulo() === (this.item().base ?? this.item().nome) ? this.b.nomeDoItemPt(this.titulo(), 'bases') : null;
  });
  protected readonly basePt = computed(() => this.b.nomeDoItemPt(this.item().base, 'bases'));
  protected readonly duplo = computed(() => {
    const i = this.item();
    return (this.tipo() === 'rare' || this.tipo() === 'unique') && !!i.base && i.base !== this.titulo();
  });
  protected readonly arte = computed(() => arteDoItem(this.item()));
  protected readonly runas = computed(() => (this.item().runas ?? []).filter((r) => r && r !== 'None'));
  protected readonly vazios = computed(() => Math.max((this.item().sockets ?? 0) - this.runas().length, 0));
  protected readonly blocos = computed(() => {
    const i = this.item();
    const blocos: { tipo: string; linhas: LinhaDeMod[] }[] = [];
    const runa = [...(i.encantamentos ?? []), ...(i.modsDeRuna ?? [])];
    if (runa.length) blocos.push({ tipo: 'rune', linhas: runa });
    if (i.implicitos?.length) blocos.push({ tipo: 'implicit', linhas: i.implicitos });
    if (i.explicitos?.length) blocos.push({ tipo: 'explicit', linhas: i.explicitos });
    return blocos;
  });
  protected readonly lado = signal('dir');
  protected readonly arteDaRuna = arteDaRuna;

  /** Abre o cartão do lado em que cabe: direita/esquerda, e para cima na metade de baixo da janela. */
  protected posicionar(e: Event): void {
    const caixa = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const h = caixa.right + 460 > window.innerWidth ? 'esq' : 'dir';
    this.lado.set(caixa.top > window.innerHeight / 2 ? `${h} acima` : h);
  }
}
