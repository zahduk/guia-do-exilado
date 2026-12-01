import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { anguloDoArco, estadoDaPassiva, type EstadoDaPassiva, type Passiva } from '../../core/build/arvore/arvore';
import { arteDaInterface } from '../../core/build/itens/arte';
import { TPipe } from '../../core/i18n/i18n';
import { ArvoreService } from './arvore.service';

/** Raio de cada tipo de passiva, em unidades da árvore. */
const RAIO = [26, 42, 58, 36, 34, 22];
const COR: Record<EstadoDaPassiva, { linha: string; borda: string; brilho: string | null }> = {
  build: { linha: '#d9a85c', borda: '#e9c27a', brilho: 'rgba(233, 194, 122, 0.35)' },
  tem: { linha: '#d9a85c', borda: '#e9c27a', brilho: 'rgba(233, 194, 122, 0.35)' },
  falta: { linha: '#a8683a', borda: '#c27a43', brilho: null },
  fora: { linha: '#c9564a', borda: '#ec6a5a', brilho: 'rgba(236, 106, 90, 0.35)' },
  nada: { linha: '#3a332c', borda: '#4d4339', brilho: null },
};
const ORDEM: EstadoDaPassiva[] = ['nada', 'falta', 'fora', 'tem', 'build'];
/** Longe assim, só os primeiros números aparecem (o resto vira uma nuvem ilegível). */
const NUMEROS_DE_LONGE = 1;

type Vista = { escala: number; x: number; y: number };
export type AtributoDiferente = { id: number; daBuild: string; seu: string };

/**
 * A árvore de passivas como no PoB: posições, ligações (retas e arcos) e ícones do jogo. Arrasta para mover,
 * roda o mouse para aproximar, passa o mouse para ler a passiva. Comparando, pinta o que você já pegou igual à
 * build, o que falta (numerado na ordem sugerida) e o que você pegou fora dela.
 */
@Component({
  selector: 'app-arvore',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="palco" #palco>
      <canvas
        #tela
        (pointerdown)="segurar($event)"
        (pointermove)="mover($event)"
        (pointerup)="soltar($event)"
        (pointerleave)="sair()"
        (wheel)="rodar($event)"
        [class.arrastando]="arrastando()"
      ></canvas>
      @if (s.erro()) {
        <p class="estado-da-arvore">{{ 'build.tree.error' | t }}</p>
      } @else if (!s.arvore()) {
        <p class="estado-da-arvore">{{ 'build.tree.loading' | t }}</p>
      }
      <div class="zoom">
        <button type="button" (click)="aproximar(1.4)" [attr.aria-label]="'build.tree.zoomIn' | t">+</button>
        <button type="button" (click)="aproximar(1 / 1.4)" [attr.aria-label]="'build.tree.zoomOut' | t">−</button>
        <button type="button" class="texto" (click)="enquadrar()">{{ 'build.tree.fit' | t }}</button>
        @if (temAscendencia()) {
          <button type="button" class="texto" (click)="enquadrarAscendencia()">{{ 'build.tree.asc' | t }}</button>
        }
      </div>
      @if (dica(); as d) {
        <div class="dica-da-arvore" [style.left.px]="d.x" [style.top.px]="d.y" [class.esquerda]="d.esquerda">
          <strong [class]="'t' + d.p.tipo">{{ s.nome(d.p) }}</strong>
          @if (d.numero) {
            <span class="estado-dica falta">{{ 'build.tree.nextN' | t: { n: d.numero } }}</span>
          } @else if (d.atributo) {
            <span class="estado-dica fora">{{ 'build.tree.attrDiff' | t: { seu: s.nomeEm(d.atributo.seu), build: s.nomeEm(d.atributo.daBuild) } }}</span>
          } @else if (d.estado !== 'nada') {
            <span class="estado-dica" [class]="d.estado">{{ 'build.tree.state.' + d.estado | t }}</span>
          }
          @for (l of s.linhas(d.p); track $index) {
            <span class="linha">{{ l }}</span>
          }
        </div>
      }
    </div>
  `,
  styleUrls: ['./comum.scss', './arvore.component.scss'],
})
export class ArvoreComponent {
  protected s = inject(ArvoreService);

  /** Ids das passivas da build seguida. */
  readonly daBuild = input.required<number[]>();
  /** Ids das suas passivas; null = não comparar. */
  readonly seus = input<number[] | null>(null);
  /** A ascendência da build: as outras ficam escondidas. */
  readonly ascendencia = input<string | null>(null);
  /** Passiva para centralizar (vem das listas abaixo da árvore); um objeto novo a cada clique. */
  readonly foco = input<{ id: number } | null>(null);
  /** Ordem sugerida de cada passiva que falta (id → número). */
  readonly numeros = input<ReadonlyMap<number, number>>(new Map());
  /** Passivas de atributo em que você escolheu diferente da build: aparecem como erro. */
  readonly diferentes = input<AtributoDiferente[]>([]);

  private palco = viewChild.required<ElementRef<HTMLDivElement>>('palco');
  private tela = viewChild.required<ElementRef<HTMLCanvasElement>>('tela');

  protected readonly arrastando = signal(false);
  protected readonly dica = signal<{
    p: Passiva;
    estado: EstadoDaPassiva;
    numero: number | null;
    atributo: AtributoDiferente | null;
    x: number;
    y: number;
    esquerda: boolean;
  } | null>(null);

  private readonly setBuild = computed(() => new Set(this.daBuild()));
  private readonly setSeus = computed(() => {
    const s = this.seus();
    return s ? new Set(s) : null;
  });
  private readonly porId = computed(() => new Map(this.diferentes().map((d) => [d.id, d])));
  /** As passivas que aparecem: a árvore toda menos as outras ascendências. */
  private readonly visiveis = computed(() => {
    const a = this.s.arvore();
    if (!a) return [];
    const asc = this.ascendencia();
    return [...a.passivas.values()].filter((p) => !p.ascendencia || p.ascendencia === asc);
  });
  protected readonly temAscendencia = computed(() => this.visiveis().some((p) => p.ascendencia));

  private vista: Vista = { escala: 0.03, x: 0, y: 0 };
  private largura = 0;
  private altura = 0;
  /** Depois que você mexe (arrasta, zoom, clica numa lista), a câmera não se reenquadra sozinha. */
  private mexeu = false;
  private pedido = 0;
  private icones = new Map<string, HTMLImageElement | 'erro'>();
  private toque: { x: number; y: number; vx: number; vy: number; moveu: boolean } | null = null;

  constructor() {
    this.s.carregar();
    const destruir = inject(DestroyRef);
    afterNextRender(() => {
      const observador = new ResizeObserver(() => this.redimensionar());
      observador.observe(this.palco().nativeElement);
      destruir.onDestroy(() => observador.disconnect());
    });

    // Redesenha quando muda a build, a comparação ou a árvore chega; sem mexer, reenquadra.
    effect(() => {
      this.visiveis();
      this.setBuild();
      this.setSeus();
      this.numeros();
      this.porId();
      if (this.s.arvore() && !this.mexeu && this.largura > 0) this.enquadrar(false);
      this.desenhar();
    });
    effect(() => {
      const f = this.foco();
      const p = f ? this.s.arvore()?.passivas.get(f.id) : null;
      if (p) {
        this.mexeu = true;
        this.centralizarEm(p.x, p.y, 0.32);
        this.desenhar();
      }
    });
    destruir.onDestroy(() => cancelAnimationFrame(this.pedido));
  }

  private estado(p: Passiva): EstadoDaPassiva {
    if (this.porId().has(p.id)) return 'fora';
    return estadoDaPassiva(p.id, this.setBuild(), this.setSeus());
  }

  private redimensionar() {
    const caixa = this.palco().nativeElement.getBoundingClientRect();
    // Janela escondida (o app começa na bandeja): espera aparecer com tamanho de verdade.
    if (caixa.width === 0 || caixa.height === 0) return;
    const centro = this.largura > 0 ? this.paraArvore(this.largura / 2, this.altura / 2) : null;
    this.largura = caixa.width;
    this.altura = caixa.height;
    const dpr = window.devicePixelRatio || 1;
    const canvas = this.tela().nativeElement;
    canvas.width = Math.round(this.largura * dpr);
    canvas.height = Math.round(this.altura * dpr);
    canvas.style.width = `${this.largura}px`;
    canvas.style.height = `${this.altura}px`;
    if (!this.mexeu) this.enquadrar(false);
    else if (centro) this.centralizarEm(centro.x, centro.y, this.vista.escala);
    this.desenhar();
  }

  // ===== Câmera =====

  private paraArvore(sx: number, sy: number) {
    return { x: (sx - this.vista.x) / this.vista.escala, y: (sy - this.vista.y) / this.vista.escala };
  }

  private escalaMinima() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of this.visiveis()) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    return Math.min(this.largura / (x1 - x0 + 800), this.altura / (y1 - y0 + 800)) * 0.9;
  }

  private centralizarEm(x: number, y: number, escala: number) {
    const e = Math.min(Math.max(escala, this.escalaMinima()), 1.1);
    this.vista = { escala: e, x: this.largura / 2 - x * e, y: this.altura / 2 - y * e };
    this.dica.set(null);
  }

  /** Enquadra o que importa: a build (e as suas passivas, comparando), sem a ascendência, que fica longe. */
  enquadrar(pedido = true) {
    const a = this.s.arvore();
    if (!a || this.largura === 0) return;
    if (pedido) this.mexeu = false;
    const ids = [...this.setBuild(), ...(this.setSeus() ?? [])];
    const ps = ids.map((id) => a.passivas.get(id)).filter((p): p is Passiva => !!p && !p.ascendencia);
    if (ps.length === 0) {
      this.centralizarEm(0, 0, 0);
    } else {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of ps) {
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }
      const margem = 700;
      const escala = Math.min(this.largura / (x1 - x0 + margem * 2), this.altura / (y1 - y0 + margem * 2));
      this.centralizarEm((x0 + x1) / 2, (y0 + y1) / 2, escala);
    }
    this.desenhar();
  }

  enquadrarAscendencia() {
    const ps = this.visiveis().filter((p) => p.ascendencia);
    if (!ps.length) return;
    this.mexeu = true;
    const x = ps.reduce((s, p) => s + p.x, 0) / ps.length;
    const y = ps.reduce((s, p) => s + p.y, 0) / ps.length;
    this.centralizarEm(x, y, 0.42);
    this.desenhar();
  }

  aproximar(fator: number, sx = this.largura / 2, sy = this.altura / 2) {
    this.mexeu = true;
    const antes = this.paraArvore(sx, sy);
    const e = Math.min(Math.max(this.vista.escala * fator, this.escalaMinima()), 1.1);
    this.vista = { escala: e, x: sx - antes.x * e, y: sy - antes.y * e };
    this.desenhar();
  }

  // ===== Mouse =====

  protected segurar(ev: PointerEvent) {
    (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
    this.toque = { x: ev.clientX, y: ev.clientY, vx: this.vista.x, vy: this.vista.y, moveu: false };
  }

  protected mover(ev: PointerEvent) {
    const t = this.toque;
    if (t) {
      const dx = ev.clientX - t.x;
      const dy = ev.clientY - t.y;
      if (!t.moveu && Math.hypot(dx, dy) > 3) {
        t.moveu = true;
        this.mexeu = true;
        this.arrastando.set(true);
        this.dica.set(null);
      }
      if (t.moveu) {
        this.vista = { ...this.vista, x: t.vx + dx, y: t.vy + dy };
        this.desenhar();
        return;
      }
    }
    const caixa = this.palco().nativeElement.getBoundingClientRect();
    const sx = ev.clientX - caixa.left;
    const sy = ev.clientY - caixa.top;
    const p = this.passivaEm(sx, sy);
    if (!p) {
      if (this.dica()) this.dica.set(null);
      return;
    }
    const esquerda = sx > this.largura - 300;
    this.dica.set({
      p,
      estado: this.estado(p),
      numero: this.numeros().get(p.id) ?? null,
      atributo: this.porId().get(p.id) ?? null,
      x: esquerda ? sx - 16 : sx + 16,
      y: Math.min(sy + 12, this.altura - 40),
      esquerda,
    });
  }

  protected soltar(ev: PointerEvent) {
    (ev.target as HTMLElement).releasePointerCapture(ev.pointerId);
    this.toque = null;
    this.arrastando.set(false);
  }

  protected sair() {
    if (!this.toque) this.dica.set(null);
  }

  protected rodar(ev: WheelEvent) {
    ev.preventDefault();
    const caixa = this.palco().nativeElement.getBoundingClientRect();
    this.aproximar(Math.pow(1.0015, -ev.deltaY), ev.clientX - caixa.left, ev.clientY - caixa.top);
    this.dica.set(null);
  }

  private passivaEm(sx: number, sy: number): Passiva | null {
    const { x, y } = this.paraArvore(sx, sy);
    const folga = 6 / this.vista.escala;
    let melhor: Passiva | null = null;
    let menor = Infinity;
    for (const p of this.visiveis()) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < RAIO[p.tipo] + folga && d < menor) {
        menor = d;
        melhor = p;
      }
    }
    return melhor;
  }

  // ===== Desenho =====

  private desenhar() {
    cancelAnimationFrame(this.pedido);
    this.pedido = requestAnimationFrame(() => this.pintar());
  }

  private icone(caminho: string): HTMLImageElement | null {
    const atual = this.icones.get(caminho);
    if (atual === 'erro') return null;
    if (atual) return atual.complete && atual.naturalWidth > 0 ? atual : null;
    const img = new Image();
    img.onload = () => this.desenhar();
    img.onerror = () => this.icones.set(caminho, 'erro');
    img.src = arteDaInterface(`${caminho}.webp`);
    this.icones.set(caminho, img);
    return null;
  }

  private pintar() {
    const a = this.s.arvore();
    const canvas = this.tela().nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx || this.largura === 0) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!a) return;

    const { escala, x: tx, y: ty } = this.vista;
    ctx.setTransform(dpr * escala, 0, 0, dpr * escala, dpr * tx, dpr * ty);
    const px = 1 / escala; // um pixel da tela em unidades da árvore
    const vis = { x0: -tx / escala - 200, y0: -ty / escala - 200, x1: (this.largura - tx) / escala + 200, y1: (this.altura - ty) / escala + 200 };
    const dentro = (p: Passiva) => p.x > vis.x0 && p.x < vis.x1 && p.y > vis.y0 && p.y < vis.y1;
    const asc = this.ascendencia();
    const mostra = (p: Passiva) => !p.ascendencia || p.ascendencia === asc;

    // Ligações: uma passada por estado, das apagadas para as acesas.
    const porEstado = new Map<EstadoDaPassiva, Path2D>(ORDEM.map((e) => [e, new Path2D()]));
    for (const l of a.ligacoes) {
      if (!mostra(l.a) || !mostra(l.b) || (!dentro(l.a) && !dentro(l.b))) continue;
      const ea = this.estado(l.a);
      const eb = this.estado(l.b);
      // A ligação acende quando as duas pontas estão no mesmo estado; com uma ponta faltando, fica tracejada.
      const estado: EstadoDaPassiva =
        ea === eb ? ea : ea === 'nada' || eb === 'nada' ? 'nada' : ea === 'falta' || eb === 'falta' ? 'falta' : 'nada';
      const caminho = porEstado.get(estado)!;
      caminho.moveTo(l.a.x, l.a.y);
      if (l.arco) {
        const g = anguloDoArco(l.a, l.b, l.arco.cx, l.arco.cy);
        caminho.arc(l.arco.cx, l.arco.cy, l.arco.r, g.inicio, g.fim, g.antiHorario);
      } else {
        caminho.lineTo(l.b.x, l.b.y);
      }
    }
    ctx.lineCap = 'round';
    for (const e of ORDEM) {
      const aceso = e !== 'nada';
      ctx.strokeStyle = COR[e].linha;
      ctx.lineWidth = Math.max(aceso ? 12 : 7, (aceso ? 2.2 : 1) * px);
      ctx.setLineDash(e === 'falta' ? [Math.max(22, 6 * px), Math.max(18, 5 * px)] : []);
      ctx.stroke(porEstado.get(e)!);
    }
    ctx.setLineDash([]);

    // Passivas: apagadas primeiro, acesas por cima.
    const comIcone = escala * RAIO[0] >= 7;
    const lista = this.visiveis().filter(dentro);
    const ordem = (p: Passiva) => ORDEM.indexOf(this.estado(p));
    lista.sort((p, q) => ordem(p) - ordem(q) || p.tipo - q.tipo);
    for (const p of lista) {
      const e = this.estado(p);
      const r = Math.max(RAIO[p.tipo], (p.tipo === 0 ? 1.6 : 2.6) * px);
      const aceso = e !== 'nada';
      const cor = COR[e];

      if (cor.brilho && (p.tipo === 1 || p.tipo === 2)) {
        ctx.shadowColor = cor.brilho;
        ctx.shadowBlur = 18 * escala * dpr;
      }
      ctx.beginPath();
      if (p.tipo === 2) this.hexagono(ctx, p.x, p.y, r);
      else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#16120f';
      ctx.fill();
      ctx.shadowBlur = 0;

      const img = comIcone && p.icone ? this.icone(p.icone) : null;
      if (img) {
        ctx.save();
        ctx.clip();
        ctx.globalAlpha = aceso ? 1 : 0.38;
        const lado = r * 2 * 0.92;
        ctx.drawImage(img, p.x - lado / 2, p.y - lado / 2, lado, lado);
        ctx.restore();
      } else if (aceso) {
        ctx.fillStyle = cor.borda;
        ctx.globalAlpha = e === 'falta' ? 0.25 : 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.beginPath();
      if (p.tipo === 2) this.hexagono(ctx, p.x, p.y, r);
      else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = cor.borda;
      ctx.lineWidth = Math.max(p.tipo === 0 ? 5 : 8, (aceso ? 1.6 : 1) * px);
      ctx.setLineDash(e === 'falta' ? [Math.max(10, 3 * px), Math.max(8, 2.5 * px)] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    this.pintarNumeros(ctx, lista, dpr);
  }

  /** O número de cada próximo ponto, num selo ao lado da passiva; de longe, só os primeiros. */
  private pintarNumeros(ctx: CanvasRenderingContext2D, lista: Passiva[], dpr: number) {
    const numeros = this.numeros();
    if (numeros.size === 0) return;
    const { escala, x: tx, y: ty } = this.vista;
    const todos = escala >= 0.09;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '600 11px "EB Garamond", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of lista) {
      const n = numeros.get(p.id);
      if (n === undefined || (!todos && n > NUMEROS_DE_LONGE)) continue;
      const r = Math.max(RAIO[p.tipo] * escala, p.tipo === 0 ? 1.6 : 2.6);
      const sx = p.x * escala + tx + r * 0.75;
      const sy = p.y * escala + ty - r * 0.75;
      const texto = String(n);
      const raio = texto.length > 1 ? 9 : 8;
      ctx.beginPath();
      ctx.arc(sx, sy, raio, 0, Math.PI * 2);
      ctx.fillStyle = n === 1 ? '#e39a5b' : '#c27a43';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#0a0908';
      ctx.stroke();
      ctx.fillStyle = '#140f0b';
      ctx.fillText(texto, sx, sy + 0.5);
    }
  }

  private hexagono(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 3) * i + Math.PI / 6;
      const px = x + Math.cos(ang) * r;
      const py = y + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
}
