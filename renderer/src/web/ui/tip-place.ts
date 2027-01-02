const SCREEN_MARGIN = 8;

// Shows the box over every panel (top layer) and says where it fits: right of the anchor, or left of it when there is no room.
export function placeTip(el: HTMLElement, anchor: { left: number; right: number; top: number }, gap: number): { left: number; top: number } {
  if (!el.matches(':popover-open')) el.showPopover();
  const { width, height } = el.getBoundingClientRect();
  const roomRight = window.innerWidth - anchor.right - gap - SCREEN_MARGIN;
  const left = width <= roomRight ? anchor.right + gap : Math.max(SCREEN_MARGIN, anchor.left - gap - width);
  const top = Math.max(SCREEN_MARGIN, Math.min(anchor.top, window.innerHeight - height - SCREEN_MARGIN));
  return { left, top };
}
