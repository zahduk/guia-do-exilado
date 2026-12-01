import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { BuildAberta } from '../../core/build/build/builds-salvas';
import type { ConjuntoDaBuild } from '../../core/build/build/importar-build';
import type { ProximoPasso } from '../../core/build/acompanhamento/comparacao';
import { resistenciasNaFase } from '../../core/build/fases/fases';
import type { TipoDeDano } from '../../core/build/motor-pob/motor-pob';
import { I18n, TPipe } from '../../core/i18n/i18n';
import { BuildService, contagemDasGemas, contagemDasPassivas, contagemDoEquipamento } from './build.service';
import { LinkDeGemasComponent } from './gemas.component';

export type TelaDaBuild = 'passivas';

const ORDEM_DOS_TIPOS: TipoDeDano[] = ['fisico', 'fogo', 'frio', 'raio', 'caos'];
/** Quantos próximos passos cabem no perfil; o resto vira "e mais N". */
const PASSOS_VISIVEIS = 4;

/**
 * Visão geral da etapa, abaixo do equipamento: à esquerda, como jogar (frases curtas) e as skills com os suportes
 * ao lado; à direita, o perfil da etapa (tipo de dano, defesa, atributos). O que falta só aparece com
 * "Mostrar o que me falta".
 */
@Component({
  selector: 'app-build-visao',
  imports: [TPipe, LinkDeGemasComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './visao-geral.component.html',
  styleUrls: ['./comum.scss', './visao-geral.component.scss'],
})
export class VisaoGeralComponent {
  protected b = inject(BuildService);
  private i18n = inject(I18n);
  readonly conjunto = input.required<ConjuntoDaBuild>();
  readonly build = input.required<BuildAberta>();
  /** Nomes (minúsculos) das gemas que você tem; null = não comparar. */
  readonly suas = input<Set<string> | null>(null);
  readonly ir = output<TelaDaBuild>();

  private numero = computed(() => new Intl.NumberFormat(this.i18n.lang(), { maximumFractionDigits: 0 }));
  protected formatar = (n: number) => this.numero().format(n);

  protected readonly resistencias = computed(() => resistenciasNaFase(this.conjunto().resistencias, this.conjunto().fase));
  /** As notas que o autor escreveu no PoB (começam fechadas); builds salvas antes desta versão não têm. */
  protected readonly notas = computed(() => this.build().resumo.notas ?? []);

  /** A parte de cada tipo no dano dos golpes, para a barra (só proporções, nada de números de dano). */
  protected readonly tipos = computed(() => {
    const porTipo = this.conjunto().fontesDeDano.porTipo;
    return ORDEM_DOS_TIPOS.filter((t) => porTipo[t] > 0)
      .sort((a, b) => porTipo[b] - porTipo[a])
      .map((t) => ({ tipo: t, parte: porTipo[t] }));
  });
  /** As frases de conversão e de dano ao longo do tempo (as de tipo e de lacaio já estão na barra e no título). */
  protected readonly detalhesDoDano = computed(() =>
    this.conjunto().dano.filter((f) => !f.startsWith('Dano de golpes') && !f.startsWith('Quem causa')),
  );

  protected readonly atributos = computed(() => {
    const c = this.conjunto();
    return [
      { chave: 'build.num.life', valor: c.vida },
      { chave: 'build.num.es', valor: c.escudoDeEnergia },
      { chave: 'build.num.armour', valor: c.armadura },
      { chave: 'build.num.evasion', valor: c.evasao },
      { chave: 'build.num.spirit', valor: c.espirito },
    ].filter((x) => x.valor > 0);
  });

  /**
   * Seu personagem contra a etapa, só comparando: quanto você já tem, as defesas que estão abaixo do mínimo da
   * fase do jogo e os primeiros próximos passos (o resto do que fazer já está marcado no equipamento e nas gemas).
   */
  protected readonly progresso = computed(() => {
    const g = this.b.guia();
    const p = this.b.personagem();
    if (!g || !p || this.suas() === null) return null;
    const linhas = [
      { tela: 'equipamento' as const, chave: 'build.tab.gear', c: contagemDoEquipamento(g) },
      { tela: 'gemas' as const, chave: 'build.tab.gems', c: contagemDasGemas(g) },
      { tela: 'passivas' as const, chave: 'build.tab.passives', c: contagemDasPassivas(g) },
    ].flatMap((x) => (x.c && x.c.total > 0 ? [{ ...x, tem: x.c.tem, total: x.c.total }] : []));

    const { veredito } = g;
    const n = this.numero();
    const vida = p.vida + p.escudoDeEnergia;
    const abaixo: { nome: string; voce: string; meta: string }[] = [];
    if (vida < veredito.meta.vidaMaisEscudo) {
      abaixo.push({ nome: this.i18n.t('build.def.lifeEs'), voce: n.format(vida), meta: n.format(veredito.meta.vidaMaisEscudo) });
    }
    for (const e of ['fogo', 'frio', 'raio'] as const) {
      if (veredito.resistencias[e] < veredito.meta.resistenciaElemental) {
        abaixo.push({ nome: this.i18n.t('build.def.res', { el: this.i18n.t('build.el.' + e) }), voce: `${veredito.resistencias[e]}%`, meta: `${veredito.meta.resistenciaElemental}%` });
      }
    }
    const caos = veredito.meta.resistenciaCaos;
    if (caos !== null && veredito.resistencias.caos < caos) {
      abaixo.push({ nome: this.i18n.t('build.def.res', { el: this.i18n.t('build.el.caos') }), voce: `${veredito.resistencias.caos}%`, meta: `${caos}%` });
    }
    const defesas = { bem: veredito.pontosFracos.length === 0, fase: this.b.nomeDaFase(g.fase.id), abaixo };

    // As defesas já aparecem acima; os passos ficam com o que falta montar (itens e gemas).
    const passos = g.proximosPassos.filter((x) => x.tipo !== 'resistencia' && x.tipo !== 'vida').map((x) => this.passo(x));
    return { linhas, defesas, passos: passos.slice(0, PASSOS_VISIVEIS), mais: Math.max(passos.length - PASSOS_VISIVEIS, 0) };
  });

  private passo(p: ProximoPasso): string {
    const n = this.numero();
    switch (p.tipo) {
      case 'resistencia':
        return this.i18n.t('build.step.resistencia', { el: this.i18n.t('build.el.' + p.elemento), tem: p.tem, meta: p.meta });
      case 'vida':
        return this.i18n.t('build.step.vida', { tem: n.format(p.tem), meta: n.format(p.meta) });
      case 'skill-principal':
        return this.i18n.t('build.step.skill', { gema: p.gema });
      case 'suporte':
        return this.i18n.t('build.step.suporte', { gema: p.gema });
      case 'unico':
        return this.i18n.t('build.step.unico', { nome: p.nome });
      case 'mod':
        return this.i18n.t('build.step.mod', { slot: this.b.nomeDoSlot(p.slot), texto: this.b.mod(p.texto) });
      case 'outra-skill':
        return this.i18n.t('build.step.outra', { gema: p.gema });
    }
  }
}
