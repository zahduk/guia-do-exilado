// Whiteboard drawing state: every change keeps the previous list, so undo/redo also covers erase and clear.

export type WbTool = 'pen' | 'arrow' | 'rect' | 'ellipse' | 'erase';
export type WbShapeKind = Exclude<WbTool, 'erase'>;
// Fraction of the board (0..1), so the drawing follows a resized game window.
export type WbPoint = readonly [number, number];

export interface WbShape {
  readonly id: number;
  readonly kind: WbShapeKind;
  readonly color: string;
  readonly width: number;
  readonly points: readonly WbPoint[];
}

export interface WbBoard {
  readonly shapes: readonly WbShape[];
  readonly past: readonly (readonly WbShape[])[];
  readonly future: readonly (readonly WbShape[])[];
}

export const WB_COLORS = ['#ff9b4a', '#ec6a5a', '#7fd18b', '#9cc0f0', '#f1ebe0'] as const;
export const WB_WIDTH_MIN = 2;
export const WB_WIDTH_MAX = 14;
export const WB_WIDTH_DEFAULT = 5;
export const WB_TOOLS: readonly WbTool[] = ['pen', 'arrow', 'rect', 'ellipse', 'erase'];

// Bounds the page (and the OBS stream) on a long session.
export const WB_HISTORY_MAX = 100;
export const WB_SHAPES_MAX = 500;

export function emptyBoard(): WbBoard {
  return { shapes: [], past: [], future: [] };
}

export function isWbColor(v: unknown): v is string {
  return typeof v === 'string' && (WB_COLORS as readonly string[]).includes(v.toLowerCase());
}

export function clampWidth(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(WB_WIDTH_MIN, Math.min(WB_WIDTH_MAX, n)) : WB_WIDTH_DEFAULT;
}

function commit(board: WbBoard, shapes: readonly WbShape[]): WbBoard {
  if (shapes === board.shapes) return board;
  const past = [...board.past, board.shapes].slice(-WB_HISTORY_MAX);
  return { shapes, past, future: [] };
}

export function addShape(board: WbBoard, shape: WbShape): WbBoard {
  const shapes = [...board.shapes, shape];
  return commit(board, shapes.length > WB_SHAPES_MAX ? shapes.slice(-WB_SHAPES_MAX) : shapes);
}

// merge: part of the same eraser drag, which undoes as one step.
export function eraseShape(board: WbBoard, id: number, merge = false): WbBoard {
  if (!board.shapes.some((s) => s.id === id)) return board;
  const shapes = board.shapes.filter((s) => s.id !== id);
  return merge && board.past.length ? { ...board, shapes } : commit(board, shapes);
}

export function clearBoard(board: WbBoard): WbBoard {
  return board.shapes.length ? commit(board, []) : board;
}

export function undo(board: WbBoard): WbBoard {
  if (!board.past.length) return board;
  const prev = board.past[board.past.length - 1];
  return { shapes: prev, past: board.past.slice(0, -1), future: [...board.future, board.shapes] };
}

export function redo(board: WbBoard): WbBoard {
  if (!board.future.length) return board;
  const next = board.future[board.future.length - 1];
  return { shapes: next, past: [...board.past, board.shapes].slice(-WB_HISTORY_MAX), future: board.future.slice(0, -1) };
}

export const canUndo = (b: WbBoard): boolean => b.past.length > 0;
export const canRedo = (b: WbBoard): boolean => b.future.length > 0;
