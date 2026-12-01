import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { contagemDoEspaco, type EspacoDoEquipamento } from '../../core/build/acompanhamento/equipamento';
import { arteDoItem } from '../../core/build/itens/arte';
import { TPipe } from '../../core/i18n/i18n';
import { BuildService } from './build.service';
import { ArteComponent, IconeDoItemComponent, MarcaComponent, raridade, tituloDoItem } from './item-do-jogo.component';

/** Onde cada lugar fica no boneco do inventário (grid-area: linha / coluna / linha final / coluna final). */
const LUGAR_NO_BONECO: Record<string, string> = {
  'Weapon 1': '1 / 1 / 5 / 3',
  Helmet: '1 / 4 / 3 / 6',
  Amulet: '2 / 6 / 3 / 7',
  'Weapon 2': '1 / 7 / 5 / 9',
  'Body Armour': '3 / 4 / 6 / 6',
  'Ring 1': '4 / 3 / 5 / 4',
  'Ring 2': '4 / 6 / 5 / 7',
  Gloves: '5 / 1 / 7 / 3',
  Belt: '6 / 4 / 7 / 6',
  Boots: '5 / 7 / 7 / 9',
  'Flask 1': '7 / 3 / 9 / 4',
  'Charm 1': '7 / 4 / 8 / 5',
  'Charm 2': '7 / 5 / 8 / 6',
  'Charm 3': '8 / 4 / 9 / 6',
  'Flask 2': '7 / 6 / 9 / 7',
};

type Estado = 'completo' | 'incompleto' | 'neutro';

function estadoDoEspaco(e: EspacoDoEquipamento): Estado {
  const { tem, total } = contagemDoEspaco(e);
  if (total === 0) return 'neutro';
  return tem === total ? 'completo' : 'incompleto';
}

/** Só os números da linha do seu item: "+41 to maximum Life" vira "+41". */
function valorDoMod(linha: string): string {
  const numeros = linha.match(/[+-]?\d+(\.\d+)?%?/g);
  return numeros ? numeros.join(' / ') : '✓';
}

/**
 * Equipamento: boneco do inventário com os itens da build e, no lugar escolhido, o item e os mods a procurar.
 * Com `comparar`, cada lugar e cada mod ficam marcados com o que o seu item já tem.
 */
@Component({
  selector: 'app-build-equipamento',
  imports: [TPipe, ArteComponent, IconeDoItemComponent, MarcaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './equipamento.component.html',
  styleUrls: ['./comum.scss', './equipamento.component.scss'],
})
export class EquipamentoComponent {
  protected b = inject(BuildService);
  readonly equipamento = input.required<EspacoDoEquipamento[]>();
  /** false: mostra só os itens da build (o que procurar); true: marca o que o seu item já tem. */
  readonly comparar = input(false);
  readonly escolhido = input<string | null>(null);
  readonly escolher = output<string>();

  protected readonly espacos = computed(() =>
    this.equipamento()
      .filter((e) => LUGAR_NO_BONECO[e.slot] && (this.comparar() || e.daBuild))
      .map((e) => {
        const item = e.daBuild ?? e.seu;
        const c = contagemDoEspaco(e);
        const estado: Estado = this.comparar() ? estadoDoEspaco(e) : 'neutro';
        return { e, lugar: LUGAR_NO_BONECO[e.slot], arte: item ? arteDoItem(item) : null, nome: item?.nome ?? '', estado, ...c };
      }),
  );

  /** O autor não pôs itens nesta etapa no Path of Building. */
  protected readonly semItensDaBuild = computed(() => !this.equipamento().some((e) => e.daBuild));

  /** Sem escolha, abre no primeiro lugar em que falta algo. */
  protected readonly atual = computed(() => {
    const lista = this.espacos();
    return lista.find((x) => x.e.slot === this.escolhido()) ?? lista.find((x) => x.estado === 'incompleto') ?? lista[0] ?? null;
  });

  protected readonly detalhe = computed(() => {
    const a = this.atual();
    if (!a) return null;
    const item = a.e.daBuild ?? a.e.seu;
    if (!item) return null;
    const r = raridade(item);
    return {
      item,
      titulo: tituloDoItem(item),
      tituloPt:
        r === 'unique'
          ? this.b.nomeDoItemPt(tituloDoItem(item), 'uniques')
          : tituloDoItem(item) === (item.base ?? item.nome)
            ? this.b.nomeDoItemPt(tituloDoItem(item), 'bases')
            : null,
      raridade: r,
      base: item.base && r !== 'normal' && item.base !== tituloDoItem(item) ? item.base : null,
      basePt: this.b.nomeDoItemPt(item.base, 'bases'),
      daBuild: !!a.e.daBuild,
      unico: a.e.unico,
      mods: a.e.mods.map((m) => ({ ...m, valor: m.seu ? valorDoMod(m.seu) : null })),
      // Sem comparar: o item da build como ele é (runas, implícitos e explícitos).
      blocos: [
        { chave: 'build.gear.runes', linhas: [...(item.encantamentos ?? []), ...(item.modsDeRuna ?? [])] },
        { chave: 'build.gear.implicit', linhas: item.implicitos ?? [] },
        { chave: 'build.gear.explicit', linhas: item.explicitos ?? [] },
      ].filter((x) => x.linhas.length),
      seu: a.e.seu,
      seuTitulo: a.e.seu ? tituloDoItem(a.e.seu) : null,
      seuRaridade: a.e.seu ? raridade(a.e.seu) : null,
    };
  });
}
