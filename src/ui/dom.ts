/** Minimal DOM helpers. */

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown> | null;

/**
 * Create an element. Attribute keys: `class`, `style` (string or object),
 * `dataset` (object), `on<event>` (listener), anything else → property if it
 * exists on the element, else attribute. Children: nodes or text.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Attrs,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      } else if (k in el && k !== 'list') {
        (el as unknown as Record<string, unknown>)[k] = v;
      } else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Node, children: (Child | Child[])[]): void {
  for (const c of children) {
    if (Array.isArray(c)) append(el, c);
    else if (c === null || c === undefined || c === false) continue;
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** A <pre> block of fixed-width lines (the original's text windows). */
export function pre(lines: string[] | string, cls = ''): HTMLPreElement {
  return h('pre', { class: 'lines ' + cls }, Array.isArray(lines) ? lines.join('\n') : lines);
}

/** Simple table from rows of cells. First row is the header when `header` is true. */
export function table(rows: (Child | Child[])[][], opts: { header?: boolean; class?: string } = {}): HTMLTableElement {
  const t = h('table', { class: opts.class ?? 'grid' });
  rows.forEach((r, i) => {
    const tr = h('tr');
    for (const c of r) tr.appendChild(h(opts.header && i === 0 ? 'th' : 'td', null, c as Child));
    t.appendChild(tr);
  });
  return t;
}
