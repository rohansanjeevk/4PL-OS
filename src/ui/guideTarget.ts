// Finding what a guide step points at (#118), shared by the guide and its tours.
const visible = (el: Element) => (el as HTMLElement).offsetParent !== null || (el as HTMLElement).getClientRects().length > 0;
/** Find what a step points at: a CSS selector after `sel:`, else an aria-label, else a control or heading whose text starts with it. */
export function findTarget(spec: string): HTMLElement | null {
  if (spec.startsWith('sel:')) return ([...document.querySelectorAll(spec.slice(4))].find(visible) as HTMLElement) ?? null;
  const roots = [document.querySelector('main'), document.querySelector('aside'), document.body].filter(Boolean) as Element[];
  for (const root of roots) {
    const byLabel = [...root.querySelectorAll('[aria-label]')].find((e) => e.getAttribute('aria-label') === spec && visible(e));
    if (byLabel) return byLabel as HTMLElement;
    const byText = [...root.querySelectorAll('button, [role="tab"], a, h1, h2, h3, th, label, summary, span, div')]
      .filter((e) => visible(e) && !e.closest('[aria-label="Guided demo"], [aria-label="Lesson"], [data-tab-group]') && !e.querySelector('[data-tab-group]'))
      .find((e) => {
        const t = (e as HTMLElement).innerText?.trim().toLowerCase() ?? '';
        const w = spec.toLowerCase();
        return t === w || (t.startsWith(w) && t.length < w.length + 40 && e.children.length <= 3);
      });
    if (byText) return byText as HTMLElement;
  }
  return null;
}
