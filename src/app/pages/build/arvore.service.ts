import { Injectable, computed, inject, signal } from '@angular/core';
import {
  chaveDaPassiva,
  lerArvore,
  type Arvore,
  type ArvoreGravada,
  type Passiva,
  type TraducaoDasPassivas,
} from '../../core/build/arvore/arvore';
import { I18n } from '../../core/i18n/i18n';

/** Nomes das passivas pequenas de atributo, que não estão nas listas do poe2db. */
const ATRIBUTOS_PT: Record<string, string> = {
  Strength: 'Força',
  Dexterity: 'Destreza',
  Intelligence: 'Inteligência',
  Attribute: 'Atributo',
};

/**
 * A árvore de passivas (public/data/arvore.json) e, em português, o nome e o texto das notáveis e keystones
 * (public/data/passivas-pt.json). Os dois só são baixados quando alguém abre a tela de passivas.
 */
@Injectable({ providedIn: 'root' })
export class ArvoreService {
  private i18n = inject(I18n);
  readonly arvore = signal<Arvore | null>(null);
  readonly erro = signal(false);
  private traducao = signal<TraducaoDasPassivas | null>(null);
  private pedida = false;

  private readonly emPortugues = computed(() => this.i18n.lang() === 'pt-BR');

  carregar(): void {
    if (this.pedida) return;
    this.pedida = true;
    fetch('data/arvore.json')
      .then((r) => r.json() as Promise<ArvoreGravada>)
      .then((g) => this.arvore.set(lerArvore(g)))
      .catch(() => {
        this.pedida = false;
        this.erro.set(true);
      });
    fetch('data/passivas-pt.json')
      .then((r) => r.json() as Promise<TraducaoDasPassivas>)
      .then((t) => this.traducao.set(t))
      .catch(() => undefined);
  }

  nome(p: Passiva): string {
    return this.nomeEm(p.nome);
  }

  /** Para nomes vindos do PoB (atributos escolhidos). */
  nomeEm(ingles: string): string {
    if (!this.emPortugues()) return ingles;
    return this.traducao()?.[chaveDaPassiva(ingles)]?.nome ?? ATRIBUTOS_PT[ingles] ?? ingles;
  }

  linhas(p: Passiva): string[] {
    if (!this.emPortugues() || (p.tipo !== 1 && p.tipo !== 2)) return p.linhas;
    return this.traducao()?.[chaveDaPassiva(p.nome)]?.linhas ?? p.linhas;
  }
}
