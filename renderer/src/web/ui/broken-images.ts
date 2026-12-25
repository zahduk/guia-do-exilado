// Without internet, or with the picture server down, the browser draws a torn page where each icon should be.
// These events do not bubble: they are only heard on the way down.
export function markBrokenImages(doc: Document): void {
  const mark = (e: Event): void => {
    if (e.target instanceof HTMLImageElement) e.target.classList.toggle('no-pic', e.type === 'error');
  };
  doc.addEventListener('error', mark, true);
  doc.addEventListener('load', mark, true);
}
