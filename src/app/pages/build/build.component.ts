import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { compararPassivas } from '../../core/build/acompanhamento/comparacao';
import { compararEquipamento } from '../../core/build/acompanhamento/equipamento';
import { listaDeAtributos, listaDeIds } from '../../core/build/arvore/arvore';
import { TPipe } from '../../core/i18n/i18n';
import { IconComponent } from '../../shared/icon.component';
import { BuildService, contagemDasPassivas, type Contagem } from './build.service';
import { EquipamentoComponent } from './equipamento.component';
import { FontesComponent } from './fontes.component';
import { MinhasBuildsComponent } from './minhas-builds.component';
import { PassivasComponent } from './passivas.component';
import { VisaoGeralComponent } from './visao-geral.component';
import { ComoUsarComponent } from './como-usar.component';

export type Aba = 'visao' | 'passivas' | 'builds' | 'fontes' | 'ajuda';
const ABAS: Aba[] = ['visao', 'passivas', 'builds', 'fontes', 'ajuda'];
/** As abas que mostram a build seguida (com o cabeçalho dela e a escolha da etapa). */
const DA_BUILD: Aba[] = ['visao', 'passivas'];
/** Gemas, Equipamento e Seu progresso viraram partes da Visão geral; endereços antigos (?tab=gemas) caem nela. */
const ANTIGAS: Record<string, Aba> = { gemas: 'visao', equipamento: 'visao', progresso: 'visao', resumo: 'visao' };
/** Sufixo das chaves de texto de cada aba (build.tab.*, build.sub.*). */
const CHAVE: Record<Aba, string> = {
  visao: 'overview',
  passivas: 'passives',
  builds: 'builds',
  fontes: 'sources',
  ajuda: 'help',
};

const SEM_PASSIVAS = { pontos: 0, pontosDeAscendencia: 0, notaveis: [] };

/**
 * Aba Build, no jeito de um guia de build: a build que você segue em primeiro plano (a visão geral, com
 * equipamento, gemas e como jogar, e as passivas da etapa escolhida) e o seu personagem em segundo (o que falta,
 * se você quiser ver, com as defesas da fase e os próximos passos no perfil). Abre numa aba com ?tab=passivas.
 */
@Component({
  selector: 'app-build',
  imports: [
    TPipe,
    IconComponent,
    VisaoGeralComponent,
    EquipamentoComponent,
    PassivasComponent,
    MinhasBuildsComponent,
    FontesComponent,
    ComoUsarComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './build.component.html',
  styleUrl: './build.component.scss',
})
export class BuildComponent {
  protected b = inject(BuildService);

  protected readonly aba = signal<Aba>('visao');
  protected readonly slot = signal<string | null>(null);

  protected readonly grupos: { titulo: string; abas: { id: Aba; icon: string; title: string }[] }[] = [
    {
      titulo: 'build.menu.guide',
      abas: [
        { id: 'visao', icon: 'book', title: 'build.tab.overview' },
        { id: 'passivas', icon: 'branch', title: 'build.tab.passives' },
      ],
    },
    {
      titulo: 'build.menu.app',
      abas: [
        { id: 'builds', icon: 'library', title: 'build.tab.builds' },
        { id: 'fontes', icon: 'database', title: 'build.tab.sources' },
        { id: 'ajuda', icon: 'info', title: 'build.tab.help' },
      ],
    },
  ];

  /** Quanto da etapa você já tem; no menu só aparece com "Mostrar o que me falta" ligado. */
  protected readonly contagens = computed<Partial<Record<Aba, Contagem | null>>>(() => {
    const g = this.b.guia();
    if (!g || !this.b.mostrarFalta()) return {};
    return { passivas: contagemDasPassivas(g) };
  });

  protected readonly chave = computed(() => CHAVE[this.aba()]);
  protected readonly daBuild = computed(() => DA_BUILD.includes(this.aba()));
  /** Comparar com o seu personagem só quando ele foi lido e você pediu. */
  protected readonly comparar = computed(() => this.b.mostrarFalta() && !!this.b.personagem());

  protected readonly etapas = computed(() => {
    const s = this.b.seguida();
    const e = this.b.etapa();
    if (!s) return [];
    return s.conjuntos.map((c, i) => ({
      indice: i,
      titulo: this.b.tituloDaEtapa(c, i),
      chave: c.titulo ?? '',
      fase: this.b.nomeDaFase(c.fase),
      on: i === (e?.indice ?? 0),
      doSeuAto: i === e?.automatica,
    }));
  });

  protected readonly equipamento = computed(() => {
    const c = this.b.conjuntoSeguido();
    return c ? compararEquipamento(this.b.personagem()?.itens ?? [], c.itens) : [];
  });
  protected readonly passivas = computed(() => {
    const c = this.b.conjuntoSeguido();
    return c ? compararPassivas(this.b.personagem()?.passivas ?? SEM_PASSIVAS, c.passivas) : null;
  });
  protected readonly nosDaBuild = computed(() => listaDeIds(this.b.conjuntoSeguido()?.passivas.nos));
  /** As suas passivas, se o cálculo do seu personagem as tem (cálculos antigos não têm). */
  protected readonly seusNos = computed(() => {
    const p = this.b.personagem();
    return p && p.passivas.nos !== undefined ? listaDeIds(p.passivas.nos) : null;
  });
  protected readonly atributosDaBuild = computed(() => listaDeAtributos(this.b.conjuntoSeguido()?.passivas.atributos));
  protected readonly seusAtributos = computed(() => listaDeAtributos(this.b.personagem()?.passivas.atributos));
  /** Nomes das gemas que você tem (em qualquer grupo), para marcar as da build. */
  protected readonly suasGemas = computed(() => {
    const p = this.b.personagem();
    if (!p || !this.comparar()) return null;
    return new Set(p.gruposDeGemas.flatMap((g) => g.gemas.map((x) => (x.nome ?? '').trim().toLowerCase())));
  });

  protected readonly semEquipamento = computed(() => {
    const p = this.b.personagem();
    return !!p && p.itens.length === 0 && this.aba() === 'visao' && this.comparar();
  });
  /** Nome, nível e onde o personagem está, para o cartão do topo do menu. */
  protected readonly cartao = computed(() => {
    const e = this.b.estado();
    const doPob = this.b.personagem();
    const s = e?.situacao;
    return {
      nome: s?.personagem?.nome ?? null,
      nivel: s?.personagem?.nivel ?? doPob?.nivel ?? null,
      fase: s?.fase ? this.b.nomeDaFase(s.fase) : null,
      area: s?.area?.nome ?? null,
      temLog: !!e?.clientTxt,
      temPersonagem: !!doPob,
    };
  });

  private router = inject(Router);
  private rota = inject(ActivatedRoute);

  constructor() {
    this.b.iniciar();
    this.rota.queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((q) => {
        const tab = q.get('tab') ?? this.b.ultimaAba;
        if (tab && ANTIGAS[tab]) this.aba.set(ANTIGAS[tab]);
        else if (tab && ABAS.includes(tab as Aba)) this.aba.set(tab as Aba);
      });
  }

  /** Escolher a etapa do seu ato volta a seguir o ato; qualquer outra fica fixa. */
  protected escolherPorIndice(indice: number): void {
    const x = this.etapas()[indice];
    if (x) void this.b.escolherEtapa(indice === this.b.etapa()?.automatica ? null : x.chave);
  }

  protected irPara(aba: Aba): void {
    this.mudarAba(aba);
  }

  /** A aba também vai para o endereço (?tab=): quem volta para a Build cai na aba em que estava. */
  private mudarAba(aba: Aba): void {
    this.aba.set(aba);
    this.b.ultimaAba = aba;
    void this.router.navigate([], { relativeTo: this.rota, queryParams: { tab: aba }, replaceUrl: true });
  }
}
