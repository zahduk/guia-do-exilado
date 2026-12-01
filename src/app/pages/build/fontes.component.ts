import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { bridge } from '../../core/bridge';
import { I18n, TPipe } from '../../core/i18n/i18n';
import { BuildService } from './build.service';

/** De onde a aba Build lê: a build do seu personagem salva no PoB, a pasta do PoB e o Client.txt do jogo. */
@Component({
  selector: 'app-build-fontes',
  imports: [TPipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (b.estado(); as e) {
      <section class="card painel ajustes">
        <p class="set-group">{{ 'build.src.group' | t }}</p>
        <div class="set-row">
          <div class="set-label">
            <span class="t">{{ 'build.src.char' | t }}</span>
            <span class="d">{{ 'build.src.charDesc' | t }}</span>
          </div>
          <div class="set-ctrl">
            @if (e.arquivosDoPob.length === 0) {
              <span class="nota">{{ 'build.src.noFiles' | t }}</span>
            } @else {
              <select [ngModel]="arquivo()" (ngModelChange)="escolher($event)" [attr.aria-label]="'build.src.char' | t">
                @for (a of e.arquivosDoPob; track a.caminho) {
                  <option [value]="a.caminho">{{ 'build.src.savedAt' | t: { nome: a.nome, d: data(a.modificadoEm) } }}</option>
                }
              </select>
            }
          </div>
        </div>
        <div class="set-row">
          <div class="set-label">
            <span class="t">{{ 'build.src.folder' | t }}</span>
            <code class="d caminho">{{ e.pastaDoPob }}</code>
          </div>
          <div class="set-ctrl">
            <button class="btn small" (click)="trocarPasta()">{{ 'build.src.change' | t }}</button>
          </div>
        </div>

        <p class="set-group">{{ 'build.src.game' | t }}</p>
        <div class="set-row">
          <div class="set-label">
            <span class="t">{{ 'build.src.log' | t }}</span>
            <span class="d">{{ 'build.src.logDesc' | t }}</span>
            <code class="d caminho">{{ e.clientTxt ?? ('build.src.logNone' | t) }}</code>
          </div>
        </div>
      </section>
    }
    <p class="nota creditos">{{ 'build.src.credits' | t: { v: b.versaoDoPob() ? 'v' + b.versaoDoPob() : ('build.src.noPob' | t) } }}</p>
  `,
  styleUrls: ['./comum.scss', './fontes.component.scss'],
})
export class FontesComponent {
  protected b = inject(BuildService);
  private i18n = inject(I18n);
  private formato = computed(() => new Intl.DateTimeFormat(this.i18n.lang(), { dateStyle: 'short', timeStyle: 'short' }));

  protected readonly arquivo = computed(() => {
    const p = this.b.estado()?.personagem;
    if (!p || p.tipo === 'sem-builds') return '';
    return p.tipo === 'pronto' ? p.personagem.arquivo.caminho : p.arquivo.caminho;
  });

  protected data = (iso: string) => this.formato().format(new Date(iso));
  protected escolher = (caminho: string) => void bridge.build.escolherPersonagem(caminho);
  protected trocarPasta = () => void bridge.build.escolherPastaDoPob();
}
