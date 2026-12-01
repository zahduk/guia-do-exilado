import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { compararEquipamento } from '../../core/build/acompanhamento/equipamento';
import type { ConjuntoDaBuild } from '../../core/build/build/importar-build';
import { fasesDoJogo } from '../../core/build/fases/fases';
import { I18n, TPipe } from '../../core/i18n/i18n';
import { BuildService } from './build.service';
import { EquipamentoComponent } from './equipamento.component';
import { VisaoGeralComponent } from './visao-geral.component';

/**
 * Minhas builds: importar e a lista das builds guardadas (seguir, atualizar, renomear, remover) em cima; embaixo,
 * a build aberta inteira, organizada como a Visão geral: os itens da build no boneco, como jogar, as skills e o
 * perfil de cada etapa. Sem comparar com o seu personagem: aqui é a build de referência como o autor montou.
 */
@Component({
  selector: 'app-build-minhas',
  imports: [TPipe, FormsModule, EquipamentoComponent, VisaoGeralComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './minhas-builds.component.html',
  styleUrls: ['./comum.scss', './minhas-builds.component.scss'],
})
export class MinhasBuildsComponent {
  protected b = inject(BuildService);
  private i18n = inject(I18n);

  protected readonly entrada = signal('');
  protected readonly renomeando = signal<{ id: string; nome: string } | null>(null);
  protected readonly removendo = signal<string | null>(null);
  protected readonly selecionado = signal(0);
  protected readonly slot = signal<string | null>(null);
  protected readonly fases = fasesDoJogo;

  private data = computed(() => new Intl.DateTimeFormat(this.i18n.lang(), { dateStyle: 'short', timeStyle: 'short' }));
  protected formatarData = (iso: string) => this.data().format(new Date(iso));

  protected readonly conjunto = computed<ConjuntoDaBuild | null>(() => this.b.aberta()?.conjuntos[this.selecionado()] ?? null);
  /** Os itens da etapa como a build pede (sem o seu personagem). */
  protected readonly equipamento = computed(() => {
    const c = this.conjunto();
    return c ? compararEquipamento([], c.itens) : [];
  });

  constructor() {
    this.b.iniciar();
    void this.b.recarregarLista();
    // Sem nada aberto, mostra a build que você segue (já calculada, não precisa do PoB de novo), também quando
    // o estado chega depois de a tela abrir.
    effect(() => {
      const r = this.b.estado()?.referencia;
      if (r?.tipo !== 'pronta' || untracked(() => this.b.aberta())) return;
      untracked(() => {
        this.b.aberta.set(r.build);
        this.abriuNova();
      });
    });
  }

  protected async importar(): Promise<void> {
    if (await this.b.importar(this.entrada())) {
      this.entrada.set('');
      this.abriuNova();
    }
  }

  protected async abrir(id: string): Promise<void> {
    if (await this.b.abrir(id)) this.abriuNova();
  }

  protected async reimportar(id: string): Promise<void> {
    if (await this.b.reimportar(id)) this.abriuNova();
  }

  protected escolherConjunto(indice: number): void {
    this.selecionado.set(indice);
    this.slot.set(null);
  }

  /** Abre no conjunto marcado como ativo no PoB. */
  private abriuNova(): void {
    const a = this.b.aberta();
    this.escolherConjunto(Math.max(a?.conjuntos.findIndex((c) => c.ativo) ?? 0, 0));
  }

  protected salvarNome(): void {
    const r = this.renomeando();
    if (!r || !r.nome.trim()) return;
    void this.b.renomear(r.id, r.nome);
    this.renomeando.set(null);
  }

  protected remover(id: string): void {
    void this.b.remover(id);
    this.removendo.set(null);
  }
}
