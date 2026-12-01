import { Injectable, computed, inject, signal } from '@angular/core';
import type { EstadoDaReferencia, EstadoDoAcompanhamento } from '../../core/build/acompanhamento/estado';
import { contagemDoEspaco } from '../../core/build/acompanhamento/equipamento';
import type { GuiaDoAcompanhamento } from '../../core/build/acompanhamento/comparacao';
import type { BuildAberta, ErroBuildSalva, ItemDaLista, ResultadoBuildSalva } from '../../core/build/build/builds-salvas';
import type { ConjuntoDaBuild } from '../../core/build/build/importar-build';
import type { GemaExplicada } from '../../core/build/gemas/gemas';
import type { NumerosDoConjunto } from '../../core/build/motor-pob/motor-pob';
import { fasesDoJogo } from '../../core/build/fases/fases';
import { bridge } from '../../core/bridge';
import { DataService } from '../../core/data.service';
import { modEmPortugues, montarModsEmPortugues, type ModsEmPortugues } from '../../core/build/itens/mods-pt';
import { I18n } from '../../core/i18n/i18n';

export type Contagem = { tem: number; total: number };

const somar = (contagens: Contagem[]): Contagem =>
  contagens.reduce((a, c) => ({ tem: a.tem + c.tem, total: a.total + c.total }), { tem: 0, total: 0 });
const marcadas = (lista: { tem: boolean }[]): Contagem => somar(lista.map((x) => ({ tem: x.tem ? 1 : 0, total: 1 })));

export const contagemDoEquipamento = (g: GuiaDoAcompanhamento): Contagem | null =>
  g.equipamento ? somar(g.equipamento.map(contagemDoEspaco)) : null;
export const contagemDasGemas = (g: GuiaDoAcompanhamento): Contagem | null =>
  g.gemas ? marcadas(g.gemas.flatMap((x) => [x.skill, ...x.suportes])) : null;
export const contagemDasPassivas = (g: GuiaDoAcompanhamento): Contagem | null =>
  g.passivas ? marcadas(g.passivas.notaveis) : null;

const CHAVE_MOSTRAR_FALTA = 'build.mostrarFalta';

function lerPreferencia(): boolean {
  try {
    return localStorage.getItem(CHAVE_MOSTRAR_FALTA) === '1';
  } catch {
    return false;
  }
}

export function idDaReferencia(referencia: EstadoDaReferencia): string | null {
  if (referencia.tipo === 'nenhuma') return null;
  return referencia.tipo === 'pronta' ? referencia.build.id : referencia.id;
}

/** Estado da aba Build: o acompanhamento (vem do processo principal) e as builds importadas. */
@Injectable({ providedIn: 'root' })
export class BuildService {
  private i18n = inject(I18n);
  private data = inject(DataService);

  readonly estado = signal<EstadoDoAcompanhamento | null>(null);
  readonly lista = signal<ItemDaLista[]>([]);
  readonly aberta = signal<BuildAberta | null>(null);
  readonly erro = signal<ErroBuildSalva | null>(null);
  /** Chave do texto do que está rodando no PoB; null quando nada roda. */
  readonly ocupado = signal<string | null>(null);
  readonly versaoDoPob = signal<string | null>(null);
  /** Respondeu ao menos uma vez: sem isso, o motor não iniciou (ex.: electron/build.cjs não gerado). */
  readonly disponivel = signal(true);

  readonly guia = computed(() => this.estado()?.guia ?? null);
  readonly seguidaId = computed(() => {
    const e = this.estado();
    return e ? idDaReferencia(e.referencia) : null;
  });

  /** A build que você segue, já calculada. */
  readonly seguida = computed<BuildAberta | null>(() => {
    const r = this.estado()?.referencia;
    return r?.tipo === 'pronta' ? r.build : null;
  });
  readonly etapa = computed(() => this.estado()?.etapa ?? null);
  /** A etapa (conjunto) da build seguida que vale agora. */
  readonly conjuntoSeguido = computed<ConjuntoDaBuild | null>(() => {
    const s = this.seguida();
    const e = this.etapa();
    return s ? (s.conjuntos[e?.indice ?? 0] ?? null) : null;
  });
  /** O seu personagem, lido do PoB. */
  readonly personagem = computed<NumerosDoConjunto | null>(() => {
    const p = this.estado()?.personagem;
    return p?.tipo === 'pronto' ? p.personagem.conjunto : null;
  });

  /** A última aba aberta na tela Build, para voltar nela ao sair e entrar de novo (enquanto o app está aberto). */
  ultimaAba: string | null = null;
  /** Mostrar, nas telas da build, o que você já tem e o que falta. Fica guardado neste computador. */
  readonly mostrarFalta = signal(lerPreferencia());

  private iniciado = false;
  /** Os mods dos itens em português (lista do site de trade nas duas línguas); carrega uma vez, com o app em português. */
  private readonly modsPt = signal<ModsEmPortugues | null>(null);
  private carregandoModsPt = false;

  mudarMostrarFalta(ligado: boolean): void {
    this.mostrarFalta.set(ligado);
    try {
      localStorage.setItem(CHAVE_MOSTRAR_FALTA, ligado ? '1' : '0');
    } catch {
      // Sem armazenamento: vale só nesta sessão.
    }
  }

  /** Fixa a etapa da build seguida; null volta a seguir a fase do jogo. */
  escolherEtapa = (titulo: string | null) => bridge.build.escolherEtapa(titulo);

  tituloDaEtapa(c: { titulo: string | null }, indice: number): string {
    return c.titulo ?? this.i18n.t('build.open.set', { n: indice + 1 });
  }

  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    bridge.build.onEstado((e) => this.estado.set(e));
    bridge.build
      .estado()
      .then((e) => {
        if (e) this.estado.set(e);
        else if (bridge.isElectron) this.disponivel.set(false);
      })
      .catch(() => this.disponivel.set(false));
    void bridge.build.versaoDoPob().then((v) => this.versaoDoPob.set(v), () => {});
    void this.recarregarLista();
  }

  async recarregarLista(): Promise<void> {
    try {
      this.lista.set(await bridge.build.listar());
    } catch {
      this.disponivel.set(false);
    }
  }

  /** Roda uma ação no PoB; abre a build devolvida. */
  async executar(chave: string, acao: () => Promise<ResultadoBuildSalva>): Promise<boolean> {
    this.ocupado.set(chave);
    this.erro.set(null);
    try {
      const r = await acao();
      if (r.ok) this.aberta.set(r.build);
      else this.erro.set(r.erro);
      return r.ok;
    } catch (e) {
      // O processo principal não respondeu (erro inesperado): avisa em vez de parar sem mensagem.
      this.erro.set({ tipo: 'falha-do-motor', detalhe: String(e) });
      return false;
    } finally {
      await this.recarregarLista();
      this.ocupado.set(null);
    }
  }

  importar = (entrada: string) => this.executar('build.imp.busy', () => bridge.build.importar(entrada));
  abrir = (id: string) => this.executar('build.busy.open', () => bridge.build.abrir(id));
  reimportar = (id: string) => this.executar('build.busy.reimport', () => bridge.build.reimportar(id));

  async renomear(id: string, nome: string): Promise<void> {
    await bridge.build.renomear(id, nome);
    const aberta = this.aberta();
    if (aberta?.id === id && nome.trim()) this.aberta.set({ ...aberta, nome: nome.trim() });
    await this.recarregarLista();
  }

  async remover(id: string): Promise<void> {
    await bridge.build.remover(id);
    if (this.aberta()?.id === id) this.aberta.set(null);
    await this.recarregarLista();
  }

  seguir = (id: string | null) => bridge.build.seguir(id);

  mudarFase(indice: number, fase: string): void {
    const aberta = this.aberta();
    if (!aberta) return;
    void bridge.build.mudarFase(aberta.id, aberta.conjuntos[indice].titulo, fase);
    this.aberta.set({ ...aberta, conjuntos: aberta.conjuntos.map((c, i) => (i === indice ? { ...c, fase } : c)) });
  }

  // --- Textos ---

  nomeDaFase(id: string): string {
    const nome = fasesDoJogo.find((f) => f.id === id)?.nome ?? id;
    if (this.i18n.lang() === 'pt-BR') return nome;
    return nome.replace('Ato', 'Act').replace('Interlúdios', 'Interludes');
  }

  nomeDoSlot(slot: string): string {
    const direto = this.i18n.t('build.slot.' + slot);
    if (direto !== 'build.slot.' + slot) return direto;
    if (slot.startsWith('Flask')) return this.i18n.t('build.slot.flask');
    if (slot.startsWith('Charm')) return this.i18n.t('build.slot.charm');
    if (slot.startsWith('Jewel')) return this.i18n.t('build.slot.jewel');
    return slot;
  }

  /** Nome em português de uma base ou de um único (poe2db), para mostrar ao lado do inglês; null sem tradução. */
  nomeDoItemPt(ingles: string | null | undefined, tipo: 'bases' | 'uniques'): string | null {
    if (!ingles || this.i18n.lang() !== 'pt-BR') return null;
    const pt = this.data.ptName(ingles, tipo);
    return pt && pt !== ingles ? pt : null;
  }

  /** O mod do item no idioma do app; sem tradução conhecida (ou ainda carregando), fica o texto em inglês. */
  mod(texto: string): string {
    if (this.i18n.lang() !== 'pt-BR') return texto;
    const mapa = this.modsPt();
    if (!mapa) {
      this.carregarModsPt();
      return texto;
    }
    return modEmPortugues(texto, mapa) ?? texto;
  }

  private carregarModsPt(): void {
    if (this.carregandoModsPt) return;
    this.carregandoModsPt = true;
    void Promise.all([bridge.price.data(), bridge.price.statsPt()])
      .then(([en, pt]) => {
        if (en.ok && pt.ok) this.modsPt.set(montarModsEmPortugues(en.data.stats as never, pt.data.stats as never));
        // Sem internet: tenta de novo na próxima vez que um mod aparecer.
        else this.carregandoModsPt = false;
      })
      .catch(() => (this.carregandoModsPt = false));
  }

  nomeDaGema(g: GemaExplicada): string {
    return g.nomePt && this.i18n.lang() === 'pt-BR' ? `${g.nomePt} (${g.nomeIngles})` : g.nomeIngles;
  }

  mensagemDeErro(erro: ErroBuildSalva): string {
    return this.i18n.t('build.err.' + erro.tipo, 'site' in erro ? { site: erro.site } : undefined);
  }
}
