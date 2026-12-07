/**
 * Building blocks of the redesigned interface. Use these (and the classes in
 * next.css) so every screen looks and behaves the same on phones and desktops.
 */
import type { Empire } from '../../engine/types';
import { Indep } from '../../engine/types';
import { empireName } from '../../engine/primintr';
import { h } from '../dom';
import { empireColor } from './nextmap';

type Child = Node | string | null | undefined | false;

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A bordered card. */
export function card(...children: Child[]): HTMLElement {
  return h('div', { class: 'nx-card' }, ...children);
}

/** A small uppercase section heading. */
export function section(title: string): HTMLElement {
  return h('h4', { class: 'nx-sec' }, title);
}

/** One labelled figure. `tone`: 'good' | 'warn' | 'bad' | ''. */
export function stat(label: string, value: string, tone = '', hint = ''): HTMLElement {
  return h('div', { class: 'nx-stat', title: hint }, h('span', null, label), h('strong', { class: tone }, value));
}

/** A responsive grid of stat() items. */
export function statGrid(...stats: Child[]): HTMLElement {
  return h('div', { class: 'nx-stats' }, ...stats);
}

/** "Yours" / empire name pill with the empire's colour dot. */
export function ownerChip(emp: Empire, viewer: Empire): HTMLElement {
  const chip = h('span', { class: 'nx-owner' }, h('i', { 'aria-hidden': 'true' }),
    emp === viewer ? 'Yours' : emp === Indep ? 'Independent' : empireName(emp));
  chip.style.setProperty('--emp', empireColor(emp));
  return chip;
}

/** A row of pill buttons. `primary` marks the main action. */
export function actions(items: { label: string; onClick: () => void; primary?: boolean; title?: string; disabled?: boolean }[]): HTMLElement {
  return h('div', { class: 'nx-actions', role: 'group' },
    items.map((a) => h('button', {
      type: 'button', class: 'nx-act' + (a.primary ? ' primary' : ''), title: a.title ?? '', disabled: !!a.disabled, onclick: a.onClick,
    }, a.label)));
}

/** A tappable list row: coloured dot, title + subtitle, right-hand text. */
export function listRow(o: { title: string; sub?: string; right?: string; flag?: string; color?: string; own?: boolean; onClick?: () => void }): HTMLElement {
  return h('button', { type: 'button', class: 'nx-row' + (o.own ? ' own' : ''), disabled: !o.onClick, onclick: o.onClick ?? null },
    o.color ? h('i', { class: 'nx-dot', style: { background: o.color }, 'aria-hidden': 'true' }) : null,
    h('span', { class: 'nx-row-main' }, h('strong', null, o.title), o.sub ? h('span', null, o.sub) : null),
    h('span', { class: 'nx-row-right' }, o.flag ? h('span', { class: 'warn' }, o.flag) : null, o.right ?? ''));
}

export interface Stepper {
  el: HTMLElement;
  input: HTMLInputElement;
  get(): number;
  set(v: number): void;
  setMax(max: number): void;
}

/**
 * A quantity row: label + note on the left; − [number] + and an "All" button on
 * the right. Values are whole numbers clamped to min..max. `onChange` fires on
 * every change (typing, buttons, set()).
 */
export function stepperRow(o: {
  label: string; note?: string; min?: number; max: number; value?: number; step?: number;
  allLabel?: string | null; onChange?: (v: number) => void;
}): Stepper {
  const min = o.min ?? 0;
  let max = o.max;
  let value = Math.max(min, Math.min(max, o.value ?? min));
  const input = h('input', {
    type: 'number', class: 'nx-step-input', min, max, value: String(value), inputMode: 'numeric',
    'aria-label': o.label,
    oninput: () => {
      let v = Math.trunc(Number(input.value));
      if (!Number.isFinite(v)) v = min;
      value = Math.max(min, Math.min(max, v));
      o.onChange?.(value);
    },
    onblur: () => { input.value = String(value); },
  });
  const set = (v: number): void => {
    value = Math.max(min, Math.min(max, Math.trunc(v)));
    if (document.activeElement !== input) input.value = String(value);
    o.onChange?.(value);
  };
  const step = (): number => o.step ?? Math.max(1, Math.round((max - min) / 10));
  const noteEl = h('span', null, o.note ?? '');
  const el = h('div', { class: 'nx-step-row' },
    h('div', { class: 'nx-step-label' }, h('strong', null, o.label), noteEl),
    h('div', { class: 'nx-stepper' },
      h('button', { type: 'button', 'aria-label': `Less: ${o.label}`, onclick: () => { input.value = ''; set(value - step()); input.value = String(value); } }, '−'),
      input,
      h('button', { type: 'button', 'aria-label': `More: ${o.label}`, onclick: () => { set(value + step()); input.value = String(value); } }, '+'),
      o.allLabel === null ? null : h('button', { type: 'button', class: 'nx-all', onclick: () => { set(value === max ? min : max); input.value = String(value); } }, o.allLabel ?? 'All'),
    ));
  return {
    el, input,
    get: () => value,
    set: (v) => { set(v); input.value = String(value); },
    setMax: (m) => { max = m; input.max = String(m); if (value > max) { value = max; input.value = String(value); } },
  };
}

export interface Meter {
  el: HTMLElement;
  /** fraction 0..1 (values above 1 show as full and "over"); text shown under the bar. */
  set(fraction: number, text: string, over?: boolean): void;
}

/** A progress/capacity bar with a caption (cargo hold, fuel, strength…). */
export function meter(ariaLabel: string): Meter {
  const fill = h('div', { class: 'nx-meter-fill' });
  const text = h('div', { class: 'nx-meter-text' });
  const el = h('div', null, h('div', { class: 'nx-meter', role: 'img', 'aria-label': ariaLabel }, fill), text);
  return {
    el,
    set: (f, t, over = f > 1) => {
      fill.style.width = `${Math.max(0, Math.min(1, f)) * 100}%`;
      fill.classList.toggle('over', over);
      text.textContent = t;
    },
  };
}

/** A footer that stays visible at the bottom of a scrolling dialog body (meters, totals, errors). */
export function stickyFoot(...children: Child[]): HTMLElement {
  return h('div', { class: 'nx-deploy-foot' }, ...children);
}

/** A collapsible block ("Full report", "Legend"); `build` runs the first time it opens. */
export function details(summary: string, build: () => Node): HTMLElement {
  const det = h('details', { class: 'nx-details' }, h('summary', null, summary));
  det.addEventListener('toggle', () => {
    if (det.open && det.childElementCount === 1) det.appendChild(build());
  });
  return det;
}

export interface Segmented {
  el: HTMLElement;
  get(): number;
  set(i: number): void;
}

let segCount = 0;
/**
 * A single choice among a few options, shown as a row of large buttons (a radio
 * group underneath, so arrow keys and screen readers work).
 */
export function segmented(o: { label: string; options: string[]; value?: number; onChange?: (i: number) => void }): Segmented {
  const name = `seg-${++segCount}`;
  let value = o.value ?? 0;
  const inputs: HTMLInputElement[] = [];
  const el = h('fieldset', { class: 'nx-seg' }, h('legend', null, o.label),
    h('div', { class: 'nx-seg-row' },
      o.options.map((text, i) => {
        const inp = h('input', { type: 'radio', name, value: String(i), checked: i === value, onchange: () => { value = i; o.onChange?.(i); } });
        inputs.push(inp);
        return h('label', null, inp, h('span', null, text));
      })));
  return {
    el,
    get: () => value,
    set: (i) => { value = i; inputs.forEach((inp, k) => { inp.checked = k === i; }); o.onChange?.(i); },
  };
}
