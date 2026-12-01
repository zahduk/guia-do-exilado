import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { TPipe } from '../../core/i18n/i18n';

type Passo = { titulo: string; texto: string; ir?: { aba: 'builds' | 'fontes'; rotulo: string } };

/** Como usar a aba Build: do link da build até o que falta no seu personagem, em passos curtos. */
@Component({
  selector: 'app-build-como-usar',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="tutorial">
      @for (p of passos; track p.titulo; let i = $index) {
        <li class="card">
          <span class="numero">{{ i + 1 }}</span>
          <div>
            <h3>{{ p.titulo | t }}</h3>
            <p>{{ p.texto | t }}</p>
            @if (p.ir; as destino) {
              <button class="link-btn" (click)="ir.emit(destino.aba)">{{ destino.rotulo | t }} →</button>
            }
          </div>
        </li>
      }
    </ol>
  `,
  styleUrls: ['./comum.scss', './como-usar.component.scss'],
})
export class ComoUsarComponent {
  readonly ir = output<'builds' | 'fontes'>();

  protected readonly passos: Passo[] = [
    { titulo: 'build.help.importT', texto: 'build.help.import', ir: { aba: 'builds', rotulo: 'build.follow.goToBuilds' } },
    { titulo: 'build.help.followT', texto: 'build.help.follow' },
    { titulo: 'build.help.stageT', texto: 'build.help.stage' },
    { titulo: 'build.help.charT', texto: 'build.help.char', ir: { aba: 'fontes', rotulo: 'build.help.goSources' } },
    { titulo: 'build.help.missingT', texto: 'build.help.missing' },
  ];
}
